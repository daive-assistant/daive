import { createHash } from "node:crypto"
import { basename, dirname, join, resolve } from "node:path"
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
import { claudeFolderOf } from "../../platform/index.ts"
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
      // As the Claude Code Daive starts finds it, never the server's own home (`claudeFolderOf`).
      const folder = claudeFolderOf(env.forClaudeCode)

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

      /**
       * The file a write lands in: `path`, or where it links to (a dotfiles repository's copy),
       * so that the link stays and its target changes. A link whose target is not there yet leads
       * to that target all the same.
       */
      const targetOf = fs.realPath(path).pipe(
        Effect.catch(() =>
          fs.readLink(path).pipe(
            Effect.map((link) => resolve(dirname(path), link)),
            Effect.orElseSucceed(() => path),
          ),
        ),
      )

      /**
       * Writes `text` through a temporary file beside the target and a rename onto it, keeping its
       * mode; a new file is the person's alone when it holds a secret. The temporary file is named
       * `<name>.daive-<time>.tmp`, so that one left by a crash is found and removed at the start.
       */
      const writeAtomic = (text: string, holdsSecret: boolean) =>
        Effect.gen(function* () {
          const target = yield* targetOf
          yield* fs.makeDirectory(dirname(target), { recursive: true })
          const mode = yield* fs.stat(target).pipe(
            Effect.map((info) => info.mode & 0o777),
            Effect.catch(() => Effect.succeed(holdsSecret ? 0o600 : 0o644)),
          )
          const temporary = `${target}.daive-${Date.now().toString(36)}.tmp`
          yield* fs.writeFileString(temporary, text, { mode })
          yield* fs
            .rename(temporary, target)
            .pipe(Effect.tapError(() => Effect.ignore(fs.remove(temporary))))
        })

      /** Removes the temporary files a write cut short left beside the target (they may hold secrets). */
      const removeLeftovers = Effect.gen(function* () {
        const target = yield* targetOf
        const prefix = `${basename(target)}.daive-`
        const names = yield* fs.readDirectory(dirname(target)).pipe(Effect.orElseSucceed(() => []))
        for (const one of names) {
          if (one.startsWith(prefix) && /^[a-z0-9]+\.tmp$/.test(one.slice(prefix.length))) {
            yield* Effect.ignore(fs.remove(join(dirname(target), one)))
          }
        }
      })
      yield* removeLeftovers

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
            const document = unmaskClaudeSettings(next, previous, plain)
            const text = formatClaudeSettings(document)
            // The reason may name the path, never the text: it is not kept.
            yield* writeAtomic(text, secretsOf(document).size > 0).pipe(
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
