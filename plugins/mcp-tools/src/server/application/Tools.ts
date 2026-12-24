import { MyScripts } from "@daive/plugin-scripts/server"
import type { MyScript } from "@daive/plugin-scripts/shared"
import { Refused } from "@daive/sdk/contracts"
import { type AuthoredFileRefused, makeAuthoredFiles, PluginFiles } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { ToolsMessages } from "../../messages.ts"
import {
  ACCEPTED_FILE,
  ACCEPTED_VERSION,
  type Acceptance,
  AcceptedFile,
  sightOf,
} from "../../shared/accepted.ts"
import { toolIssues } from "../../shared/issues.ts"
import { parametersOf } from "../../shared/modelView.ts"
import type { ToolEntry, ToolsState } from "../../shared/rpcs.ts"
import { TOOL_VERSION, ToolDocument } from "../../shared/tool.ts"
import { choicesOf, entriesOf } from "../domain/entries.ts"

const t = ToolsMessages.text

/** How what I accepted is kept: mine, on this machine. */
const ACCEPTED_SPEC = {
  schema: AcceptedFile,
  version: ACCEPTED_VERSION,
  empty: { version: ACCEPTED_VERSION, tools: {} } as AcceptedFile,
  mode: 0o600,
} as const

const NOTHING_ACCEPTED: AcceptedFile = ACCEPTED_SPEC.empty

/**
 * My MCP Tools, one JSON file each in the plugin's authored folder (`<project>/mcp-tools/<name>.json`,
 * in git with the project): the file is the truth, read again when it changes, never written over
 * when it does not read. Beside them, which ones I accepted on this machine (`accepted.json` of the
 * plugin's data, never in git): what `git pull` brings waits for my yes. This service is the one
 * writer of both, and only the calls of my pages reach its writes.
 */
export class Tools extends Context.Service<
  Tools,
  {
    /** The tools and the scripts, at once and on every change. */
    readonly changes: Stream.Stream<ToolsState>
    /** The folder of the files (it may not exist yet). */
    readonly folder: string
    /** The tools as the disk says them now. */
    readonly now: Effect.Effect<ToolsState>
    readonly save: (input: {
      readonly previous: string | null
      readonly name: string
      readonly document: ToolDocument
      readonly base: string | null
    }) => Effect.Effect<ToolEntry, Refused>
    readonly accept: (name: string, sight: string) => Effect.Effect<void, Refused>
    readonly remove: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-mcp-tools/Tools") {
  static readonly layer = Layer.effect(
    Tools,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const scripts = yield* MyScripts
      const authored = yield* makeAuthoredFiles({ schema: ToolDocument, version: TOOL_VERSION })
      // The digest is compared and the file written under one lock: two saves never both pass.
      const lock = yield* Semaphore.make(1)
      const revision = yield* SubscriptionRef.make(0)

      // Opened with the first tool, not at start, so that a sandbox's seed can write it before.
      const opened = yield* Effect.cached(
        files.file(ACCEPTED_FILE, ACCEPTED_SPEC).pipe(
          Effect.tapError((tooNew) =>
            Effect.logWarning(
              `The accepted MCP Tools were written by a newer Daive (${tooNew.path}): no session is given one.`,
            ),
          ),
          Effect.option,
          Effect.map((file) => (file._tag === "Some" ? file.value : null)),
        ),
      )
      const accepted = Effect.flatMap(opened, (file) =>
        file === null ? Effect.succeed(NOTHING_ACCEPTED) : file.read,
      )
      const change = (f: (tools: AcceptedFile["tools"]) => AcceptedFile["tools"]) =>
        Effect.gen(function* () {
          const file = yield* opened
          if (file === null) return
          yield* file.update((now) => ({ version: ACCEPTED_VERSION, tools: f(now.tools) }))
          yield* SubscriptionRef.update(revision, (count) => count + 1)
        })
      const record = (name: string, document: ToolDocument, script: MyScript) =>
        Effect.gen(function* () {
          const at = yield* Clock.currentTimeMillis
          const sight = sightOf(document, parametersOf(script, document.parameters))
          const acceptance: Acceptance = { ...sight, at }
          yield* change((tools) => ({ ...tools, [name]: acceptance }))
        })

      const stateOf = (folder: ReturnType<typeof authored.peek>, all: ReadonlyArray<MyScript>) =>
        Effect.gen(function* () {
          const known = folder.files.length === 0 ? NOTHING_ACCEPTED : yield* accepted
          const tools = entriesOf(folder, all, known)
          return { tools, scripts: choicesOf(all, tools), folder: authored.folder }
        })

      const now = Effect.gen(function* () {
        return yield* stateOf(yield* authored.current, yield* scripts.list)
      })

      /**
       * The inputs of a script I approved are seen: they become what I accepted of its tools, so
       * that the script changing later is measured from there.
       */
      const follow = Effect.fnUntraced(function* (state: ToolsState) {
        const known = yield* accepted
        for (const { name, document, script, standing, parameters } of state.tools) {
          if (document === null || script === null || !script.approved) continue
          const before = Object.hasOwn(known.tools, name) ? known.tools[name] : undefined
          if (standing !== "accepted" || before === undefined) continue
          if (before.parameters !== sightOf(document, parameters).parameters) {
            yield* record(name, document, script)
          }
        }
      })

      const state = yield* SubscriptionRef.make<ToolsState | null>(null)
      yield* Stream.zipLatestWith(
        Stream.zipLatest(authored.changes, scripts.changes),
        SubscriptionRef.changes(revision),
        ([folder, all]) => ({ folder, all }),
      ).pipe(
        Stream.mapEffect(({ folder, all }) => stateOf(folder, all)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        Stream.runForEach((next) =>
          Effect.andThen(
            SubscriptionRef.set(state, next),
            next.tools.length === 0 ? Effect.void : follow(next),
          ),
        ),
        Effect.forkScoped,
      )

      /** The tool `name` as it is now, refused unless it is there and as I read it. */
      const asRead = (all: ReadonlyArray<ToolEntry>, name: string, base: string | null) =>
        Effect.gen(function* () {
          const found = all.find((one) => one.name === name)
          if (found === undefined) {
            return yield* new Refused({ message: t("refused.unknown", { name }) })
          }
          if (found.digest !== base) return yield* new Refused({ message: t("refused.changed") })
          return found
        })

      const written = <A>(effect: Effect.Effect<A, AuthoredFileRefused>) =>
        effect.pipe(
          Effect.mapError(
            ({ detail }) => new Refused({ message: t("refused.write", { reason: detail }) }),
          ),
        )

      const forget = (name: string) => change(({ [name]: _gone, ...rest }) => rest)

      const save = Effect.fn("mcp-tools.Tools.save")(function* ({
        previous,
        name,
        document,
        base,
      }: {
        readonly previous: string | null
        readonly name: string
        readonly document: ToolDocument
        readonly base: string | null
      }) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const before = yield* now
            const script =
              before.scripts.find((one) => one.script.name === document.script)?.script ?? null
            const issues = toolIssues(name, document, script)
            if (issues.length > 0 || script === null) {
              return yield* new Refused({ message: t("refused.issues"), issues })
            }
            if (previous !== null) yield* asRead(before.tools, previous, base)
            if (name !== previous && before.tools.some((one) => one.name === name)) {
              return yield* new Refused({ message: t("refused.exists", { name }) })
            }
            // My yes first: no session ever reads the file without it.
            yield* record(name, document, script)
            yield* written(authored.write(name, document))
            if (previous !== null && previous !== name) {
              yield* written(authored.remove(previous))
              yield* forget(previous)
            }
            const saved = (yield* now).tools.find((one) => one.name === name)
            return saved ?? (yield* new Refused({ message: t("refused.unknown", { name }) }))
          }),
        )
      })

      const accept = Effect.fn("mcp-tools.Tools.accept")(function* (name: string, sight: string) {
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const found = (yield* now).tools.find((one) => one.name === name)
            if (found?.document == null || found.script === null) {
              return yield* new Refused({ message: t("refused.unknown", { name }) })
            }
            if (found.sight !== sight) return yield* new Refused({ message: t("refused.changed") })
            yield* record(name, found.document, found.script)
          }),
        )
      })

      const remove = Effect.fn("mcp-tools.Tools.remove")(function* (name: string, base: string) {
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            yield* asRead((yield* now).tools, name, base)
            yield* written(authored.remove(name))
            yield* forget(name)
          }),
        )
      })

      return Tools.of({
        changes: SubscriptionRef.changes(state).pipe(
          Stream.filter((one): one is ToolsState => one !== null),
        ),
        folder: authored.folder,
        now,
        save,
        accept,
        remove,
      })
    }),
  )
}
