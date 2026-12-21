import { Refused } from "@daive/sdk/contracts"
import { PluginContext, PluginSettings } from "@daive/sdk/server"
import { Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import { VsCodeMessages } from "../../messages.ts"
import {
  type Beside,
  type EditorAsk,
  type EditorsState,
  type EditorWindow,
  type OpenAt,
  PROGRAMS,
  type Program,
  VsCode,
} from "../../shared/index.ts"
import { type FoundProgram, PROGRAM_NAMES, Programs } from "../ports/Programs.ts"
import { BesideEditor } from "./BesideEditor.ts"
import { CompanionPackage } from "./CompanionPackage.ts"
import { Companions } from "./Companions.ts"
import { MyEditor } from "./MyEditor.ts"
import { type Copied, MySettings } from "./MySettings.ts"

/** What the setting `where` asks for. */
type Where = "auto" | "beside" | "window"

/**
 * Where `where` opens VS Code now: beside the conversation when it asks so, or when it is `auto`
 * and code-server can run; in my own window otherwise. Pure.
 */
export const whereOf = (where: Where, beside: Beside): "beside" | "window" =>
  where === "window"
    ? "window"
    : where === "beside"
      ? "beside"
      : beside._tag === "Missing" || beside._tag === "TooOld"
        ? "window"
        : "beside"

/**
 * Whether my editor has the Daive extension of this Daive: what its connected windows say, else
 * what was added to it from here (`added`, the hash in `mine.json`); `missing` when neither. Pure.
 */
export const companionOf = (
  hash: string,
  windows: ReadonlyArray<EditorWindow>,
  added: string | null,
): "missing" | "old" | "current" => {
  const mine = windows.filter((window) => !window.beside)
  if (mine.length > 0) return mine.some((window) => window.current) ? "current" : "old"
  if (added === null) return "missing"
  return added === hash ? "current" : "old"
}

/** What the RPCs call: the editors of this machine, and opening a folder in one. */
export class Editors extends Context.Service<
  Editors,
  {
    /** The state, once the programs were looked for, then at every change. */
    readonly watch: Stream.Stream<EditorsState>
    /** Looks for the programs again. */
    readonly check: Effect.Effect<void>
    /** Stops VS Code beside the conversation. */
    readonly stopBeside: Effect.Effect<void>
    /** Adds the Daive extension to my editor; only my click calls it. */
    readonly addCompanion: Effect.Effect<void, Refused>
    /** Copies my VS Code settings again into the profile beside the conversation; how many files. */
    readonly useMySettings: Effect.Effect<number, Refused>
    /** What the windows ask of the page `client`. */
    readonly asks: (client: string) => Stream.Stream<EditorAsk>
    /** The page `client` got the focus. */
    readonly focused: (client: string) => Effect.Effect<void>
    /** Opens `folder` (on `at`) where it is asked. */
    readonly open: (
      folder: string,
      at: OpenAt | null,
      where: "beside" | "window",
    ) => Effect.Effect<
      {
        readonly folder: string
        readonly frame: { readonly port: number; readonly path: string } | null
      },
      Refused
    >
  }
>()("vscode/Editors") {
  static readonly layer = Layer.effect(
    Editors,
    Effect.gen(function* () {
      const programs = yield* Programs
      const mine = yield* MyEditor
      const settings = yield* PluginSettings
      const context = yield* PluginContext
      const companions = yield* Companions
      const beside = yield* BesideEditor
      const mySettings = yield* MySettings
      const { hash } = yield* (yield* CompanionPackage).package
      const scope = yield* Effect.scope

      /** The program found by the last look: `undefined` before the first ended. */
      const found = yield* SubscriptionRef.make<FoundProgram | null | undefined>(undefined)
      const where = yield* SubscriptionRef.make<Where>("auto")

      const stateOf = (
        program: FoundProgram | null,
        setting: Where,
        windows: ReadonlyArray<EditorWindow>,
        added: string | null,
        besideNow: Beside,
        copied: Copied | null,
      ): EditorsState => ({
        beside: besideNow,
        mine:
          program === null
            ? null
            : {
                program: program.program,
                name: PROGRAM_NAMES[program.program],
                version: program.version,
                companion: companionOf(hash, windows, added),
              },
        looked: [...PROGRAMS],
        windows,
        where: whereOf(setting, besideNow),
        copied:
          copied === null
            ? null
            : { from: PROGRAM_NAMES[copied.from as Program] ?? copied.from, at: copied.at },
        rendezvous: context.mode === "production" ? null : companions.rendezvous,
      })

      const look = Effect.gen(function* () {
        yield* SubscriptionRef.set(found, yield* programs.find)
      })

      // The setting, as it is now and at each change; the programs, once at the start.
      yield* settings.changes.pipe(
        Stream.mapEffect(() => settings.read(VsCode.settings)),
        Stream.runForEach((values) => SubscriptionRef.set(where, values.where)),
        Effect.forkScoped,
      )
      yield* Effect.forkScoped(look)

      const program = Effect.gen(function* () {
        const now = yield* SubscriptionRef.get(found)
        if (now !== undefined && now !== null) return now
        yield* look
        return yield* SubscriptionRef.get(found)
      })

      return Editors.of({
        watch: Stream.zipLatestAll(
          SubscriptionRef.changes(found),
          SubscriptionRef.changes(where),
          companions.windows,
          mine.added,
          beside.state,
          mySettings.copied,
        ).pipe(
          Stream.filter(([program]) => program !== undefined),
          Stream.map(([program, setting, windows, added, besideNow, copied]) =>
            stateOf(program ?? null, setting, windows, added, besideNow, copied),
          ),
        ),
        addCompanion: Effect.fn("vscode.Editors.addCompanion")(function* () {
          const editor = yield* program
          if (editor === null || editor === undefined) {
            return yield* new Refused({ message: VsCodeMessages.text("refused.noEditor") })
          }
          yield* mine.addCompanion(editor)
        })(),
        useMySettings: Effect.fn("vscode.Editors.useMySettings")(function* () {
          return yield* mySettings.again
        })(),
        asks: companions.asks,
        focused: Effect.fn("vscode.Editors.focused")(function* (client) {
          yield* companions.focused(client)
        }),
        check: Effect.fn("vscode.Editors.check")(function* () {
          yield* Effect.all([look, beside.look], { concurrency: 2, discard: true })
        })(),
        stopBeside: Effect.fn("vscode.Editors.stopBeside")(function* () {
          yield* beside.stop
        })(),
        open: Effect.fn("vscode.Editors.open")(function* (folder, at, where) {
          if (where === "beside") {
            const { root, shown } = yield* mine.plan(folder, at)
            const frame = yield* beside.open(root)
            // The window beside shows the lines once the page framed it and its extension connected.
            if (shown !== null) {
              yield* companions
                .open(root, shown, true, true)
                .pipe(Effect.ignore, Effect.forkIn(scope))
            }
            return { folder: root, frame }
          }
          const editor = yield* program
          if (editor === null || editor === undefined) {
            return yield* new Refused({ message: VsCodeMessages.text("refused.noEditor") })
          }
          yield* mine.open(editor, folder, at)
          return { folder, frame: null }
        }),
      })
    }),
  )
}
