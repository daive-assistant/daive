import { createHash } from "node:crypto"
import { dirname, join } from "node:path"
import {
  type ClaudeSettingsChange,
  type ClaudeSettingsDocument,
  type ClaudeSettingsView,
  Refused,
  SettingsMessages,
} from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Redacted,
  Schedule,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  CLAUDE_SETTINGS_FILE_NAME,
  formatClaudeSettings,
  maskClaudeSettings,
  type ParsedClaudeSettings,
  parseClaudeSettings,
  patchClaudeSettings,
  secretsOf,
  unmaskClaudeSettings,
} from "../domain/claudeSettingsFile.ts"

/** How often the file is read again besides the folder's events (a watch may miss some). */
const POLL_EVERY = "3 seconds"

/** How soon a folder that could not be watched is tried again. */
const WATCH_AGAIN_EVERY = "1 second"

/**
 * The folder of Claude Code's configuration, as the Claude Code Daive starts finds it: its
 * `CLAUDE_CONFIG_DIR`, else `.claude` in its `HOME`. `null` when its environment names neither:
 * never the server's own home, which in the sandbox and the tests is the person's.
 */
export const claudeConfigDirOf = (
  forClaudeCode: Readonly<Record<string, string>>,
): string | null => {
  const configured = forClaudeCode.CLAUDE_CONFIG_DIR
  if (configured !== undefined && configured !== "") return configured
  const home = forClaudeCode.HOME
  return home === undefined || home === "" ? null : join(home, ".claude")
}

/** What a save must name: a digest of the text it was made on. `null` when there is no file. */
export const revisionOf = (text: string | null): string | null =>
  text === null ? null : createHash("sha256").update(text).digest("hex").slice(0, 16)

/** The file as it was last read: its text (`null`: none) and what the browser may see of it. */
interface Read {
  readonly text: string | null
  readonly parsed: ParsedClaudeSettings
  readonly view: ClaudeSettingsView
}

const viewOf = (path: string, text: string | null, parsed: ParsedClaudeSettings) => {
  switch (parsed._tag) {
    case "Missing":
      return { path, state: { _tag: "Missing" } } as const
    case "Broken":
      return {
        path,
        state: { _tag: "Broken", line: parsed.line, notObject: parsed.notObject },
      } as const
    case "Present": {
      const { shown, hidden } = maskClaudeSettings(parsed.document)
      return {
        path,
        state: { _tag: "Present", document: shown, hidden, revision: revisionOf(text) ?? "" },
      } as const
    }
  }
}

const refused = (
  key: "claudeSettingsChanged" | "claudeSettingsBroken" | "claudeSettingsWriteFailed",
) => new Refused({ message: SettingsMessages.text(key) })

/** What `set` takes: the change, the revision it was made on, the secrets of `env` it names. */
export interface ClaudeSettingsSet {
  readonly revision: string | null
  readonly change: ClaudeSettingsChange
  readonly secrets: Readonly<Record<string, Redacted.Redacted<string> | null>>
}

/**
 * Claude Code's user `settings.json`, which every session of Daive loads as the CLI does: read,
 * followed, written. Its folder is the one `ChildEnv.forClaudeCode` names: the person's in the
 * real app, `<home>/user-home/.claude` in the sandbox and the tests. The secret values of its
 * `env` never leave this service but to the file and the `Redactor`.
 */
export class ClaudeSettings extends Context.Service<
  ClaudeSettings,
  {
    /** Now, then on every change of the file, by Daive or anyone else. */
    readonly changes: Stream.Stream<ClaudeSettingsView>
    /**
     * Writes a change made on `revision`. Refused when the file changed since or does not parse;
     * nothing is written then.
     */
    readonly set: (input: ClaudeSettingsSet) => Effect.Effect<ClaudeSettingsView, Refused>
    /** The secret values of `env`, now and on every change: for the `Redactor`. */
    readonly secretValues: Stream.Stream<ReadonlyArray<Redacted.Redacted<string>>>
  }
>()("@daive/core/server/settings/ClaudeSettings") {
  static readonly layer = Layer.effect(
    ClaudeSettings,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const env = yield* ChildEnv
      const folder = claudeConfigDirOf(env.forClaudeCode)

      if (folder === null) {
        // No folder Claude Code would read: nothing to show, nothing ever written.
        const set = Effect.fn("settings.ClaudeSettings.set")(function* (_input: ClaudeSettingsSet) {
          return yield* refused("claudeSettingsWriteFailed")
        })
        return ClaudeSettings.of({
          changes: Stream.succeed<ClaudeSettingsView>({
            path: "",
            state: { _tag: "Broken", line: null, notObject: false },
          }),
          set,
          secretValues: Stream.succeed([]),
        })
      }

      const path = join(folder, CLAUDE_SETTINGS_FILE_NAME)

      const readText = fs.readFileString(path).pipe(
        Effect.map((text): string | null => text),
        Effect.catch((error) =>
          // Unreadable is never taken for missing: a save would overwrite what it holds.
          error.reason._tag === "NotFound" ? Effect.succeed(null) : Effect.fail(error),
        ),
      )

      const readOf = (text: string | null): Read => {
        const parsed = parseClaudeSettings(text)
        return { text, parsed, view: viewOf(path, text, parsed) }
      }

      /** The file now; one that cannot be read shows as broken, and is never written. */
      const readNow = readText.pipe(
        Effect.map(readOf),
        Effect.catch(() =>
          Effect.succeed<Read>({
            text: "",
            parsed: { _tag: "Broken", line: null, notObject: false },
            view: { path, state: { _tag: "Broken", line: null, notObject: false } },
          }),
        ),
      )

      const current = yield* SubscriptionRef.make(yield* readNow)
      const writing = yield* Semaphore.make(1)

      /** Sets the state when the file changed: a poll that finds the same text emits nothing. */
      const refresh = Effect.gen(function* () {
        const next = yield* readNow
        const before = yield* SubscriptionRef.get(current)
        if (before.text !== next.text || before.parsed._tag !== next.parsed._tag) {
          yield* SubscriptionRef.set(current, next)
        }
        return next
      })

      yield* Stream.mergeAll(
        [
          // The folder, not the file: the file may not exist yet, and an editor replaces it. A
          // folder not there yet (no Claude Code run so far) is watched once it is.
          fs.watch(folder).pipe(
            Stream.as(undefined),
            Stream.retry(Schedule.spaced(WATCH_AGAIN_EVERY)),
            Stream.catch(() => Stream.empty),
          ),
          Stream.tick(POLL_EVERY),
        ],
        { concurrency: "unbounded" },
      ).pipe(
        Stream.debounce("100 millis"),
        Stream.runForEach(() => writing.withPermits(1)(refresh)),
        Effect.forkScoped,
      )

      /** Writes `text` through a temporary file of the same folder and a rename, keeping the mode. */
      const writeAtomic = (text: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(dirname(path), { recursive: true })
          const mode = yield* fs.stat(path).pipe(
            Effect.map((info) => info.mode & 0o777),
            Effect.catch(() => Effect.succeed(0o644)),
          )
          const temporary = `${path}.daive-${Date.now().toString(36)}.tmp`
          yield* fs.writeFileString(temporary, text, { mode })
          yield* fs
            .rename(temporary, path)
            .pipe(Effect.tapError(() => Effect.ignore(fs.remove(temporary))))
        })

      const set = Effect.fn("settings.ClaudeSettings.set")(function* ({
        revision,
        change,
        secrets,
      }: ClaudeSettingsSet) {
        return yield* writing.withPermits(1)(
          Effect.gen(function* () {
            for (const [name, value] of Object.entries(secrets)) {
              if (value !== null && Redacted.value(value).trim() === "") {
                return yield* new Refused({
                  message: SettingsMessages.text("claudeSettingsEmptySecret", { name }),
                })
              }
            }
            // Read again, not the state: the file may have changed since the last event.
            const now = yield* refresh
            if (now.parsed._tag === "Broken") return yield* refused("claudeSettingsBroken")
            if (revisionOf(now.text) !== revision) return yield* refused("claudeSettingsChanged")
            const previous: ClaudeSettingsDocument | null =
              now.parsed._tag === "Present" ? now.parsed.document : null
            const shown = previous === null ? {} : maskClaudeSettings(previous).shown
            const next =
              change._tag === "Patch" ? patchClaudeSettings(shown, change.patch) : change.document
            const plain = Object.fromEntries(
              Object.entries(secrets).map(([name, value]) => [
                name,
                value === null ? null : Redacted.value(value),
              ]),
            )
            const text = formatClaudeSettings(unmaskClaudeSettings(next, previous, plain))
            // The reason may name the path, never the text: it is not kept.
            yield* writeAtomic(text).pipe(
              Effect.mapError(() => refused("claudeSettingsWriteFailed")),
            )
            return (yield* refresh).view
          }),
        )
      })

      return ClaudeSettings.of({
        changes: SubscriptionRef.changes(current).pipe(Stream.map((read) => read.view)),
        set,
        secretValues: SubscriptionRef.changes(current).pipe(
          Stream.map((read) =>
            read.parsed._tag === "Present"
              ? [...secretsOf(read.parsed.document).values()].map((value) => Redacted.make(value))
              : [],
          ),
        ),
      })
    }),
  )
}
