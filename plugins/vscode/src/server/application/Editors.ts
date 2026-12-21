import { Refused } from "@daive/sdk/contracts"
import { PluginSettings } from "@daive/sdk/server"
import { Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import { VsCodeMessages } from "../../messages.ts"
import {
  type Beside,
  type EditorsState,
  type OpenAt,
  PROGRAMS,
  VsCode,
} from "../../shared/index.ts"
import { type FoundProgram, PROGRAM_NAMES, Programs } from "../ports/Programs.ts"
import { MyEditor } from "./MyEditor.ts"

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

/** What the RPCs call: the editors of this machine, and opening a folder in one. */
export class Editors extends Context.Service<
  Editors,
  {
    /** The state, once the programs were looked for, then at every change. */
    readonly watch: Stream.Stream<EditorsState>
    /** Looks for the programs again. */
    readonly check: Effect.Effect<void>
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

      /** The program found by the last look: `undefined` before the first ended. */
      const found = yield* SubscriptionRef.make<FoundProgram | null | undefined>(undefined)
      /** Until code-server comes (step 4), nothing runs beside the conversation. */
      const beside: Beside = { _tag: "Missing" }
      const where = yield* SubscriptionRef.make<Where>("auto")

      const stateOf = (program: FoundProgram | null, setting: Where): EditorsState => ({
        beside,
        mine:
          program === null
            ? null
            : {
                program: program.program,
                name: PROGRAM_NAMES[program.program],
                version: program.version,
                companion: "unknown",
              },
        looked: [...PROGRAMS],
        windows: [],
        where: whereOf(setting, beside),
        copied: null,
        rendezvous: null,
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
        watch: Stream.zipLatest(
          SubscriptionRef.changes(found),
          SubscriptionRef.changes(where),
        ).pipe(
          Stream.filter(([program]) => program !== undefined),
          Stream.map(([program, setting]) => stateOf(program ?? null, setting)),
        ),
        check: Effect.fn("vscode.Editors.check")(function* () {
          yield* look
        })(),
        open: Effect.fn("vscode.Editors.open")(function* (folder, at, where) {
          if (where === "beside") {
            return yield* new Refused({ message: VsCodeMessages.text("refused.besideLater") })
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
