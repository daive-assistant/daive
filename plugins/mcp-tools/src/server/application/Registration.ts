import { MyScripts } from "@daive/plugin-scripts/server"
import type { MyScript } from "@daive/plugin-scripts/shared"
import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import { literal } from "@daive/sdk/contracts"
import {
  Catalog,
  type MadeToolArgs,
  type SessionCall,
  SessionTools,
  type ToolBehaviour,
} from "@daive/sdk/server"
import { Effect, Exit, Layer, Scope, Stream } from "effect"
import { ToolsMessages } from "../../messages.ts"
import { targetKindsOf } from "../../shared/modelView.ts"
import type { ToolsState } from "../../shared/rpcs.ts"
import { declaredOf } from "../../shared/tool.ts"
import {
  answerOf,
  type GivenTool,
  givenOf,
  keyOf,
  previewOf,
  splitArgs,
  stillSame,
  targetNotOne,
} from "../domain/calls.ts"
import { Tools } from "./Tools.ts"

const failed = (message: string) => Effect.fail({ message })

/**
 * What a tool does: a call launches its script for the session (`script:<name>`), a run like any
 * other, with its grant, its cards and its log, and gives the model its end. It does nothing else,
 * and approves nothing.
 */
const behaviourOf = (
  given: GivenTool,
  deps: {
    readonly catalog: Catalog["Service"]
    readonly scripts: MyScripts["Service"]
  },
): ToolBehaviour<MadeToolArgs> => {
  const { document } = given
  const declared = declaredOf(document)

  const targetOf = (script: MyScript, text: string) =>
    Effect.gen(function* () {
      const kinds = targetKindsOf(script)
      const found = (yield* deps.catalog.parse(text)).filter(
        ({ ref }) => kinds.includes("*") || kinds.includes(ref.kind),
      )
      const [only] = found
      return only === undefined || found.length > 1
        ? yield* failed(targetNotOne(text, script))
        : only.ref
    })

  const handler = (args: MadeToolArgs, call: SessionCall) =>
    Effect.gen(function* () {
      if (call.launch === undefined) return yield* failed("This session launches nothing.")
      const { target, inputs } = splitArgs(given.script, args)
      const ref = target === null ? null : yield* targetOf(given.script, target)
      // Read again last, just before it starts: the card may have waited while the script changed.
      const now = (yield* deps.scripts.list).find((one) => one.name === given.script.name)
      const why = stillSame(given, now)
      if (why !== null) return yield* failed(why)
      const end = yield* call.launch({
        subject: { kind: SCRIPT_KIND, name: given.script.name },
        ...(ref === null ? {} : { target: ref }),
        inputs,
        timeoutSeconds: declared.timeout,
      })
      // Before it can fail: what it says of its failure was written outside too.
      if (declared.outside && call.markOutside !== undefined) yield* call.markOutside
      const answer = answerOf(given, end)
      return end.status === "succeeded" ? answer : yield* failed(JSON.stringify(answer))
    })

  return {
    label: literal(document.label),
    offered: true,
    everywhere: declared.everywhere,
    writes: given.writes,
    ...(declared.outside ? { trust: "outside" as const } : {}),
    ...(given.asks
      ? {
          confirm: {
            preview: (args: MadeToolArgs) => Effect.succeed(previewOf(given, args)),
            allow: ToolsMessages.text("card.allow"),
          },
        }
      : {}),
    handler,
  }
}

/**
 * Gives the sessions my tools, for as long as the plugin is loaded: each that reads, whose script
 * runs and that I accepted on this machine. One that changed is taken back, then given again as it
 * is now: an open session has it so with its next process.
 */
export const Registration = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools
    const sessionTools = yield* SessionTools
    const catalog = yield* Catalog
    const scripts = yield* MyScripts
    const parent = yield* Effect.scope
    const held = new Map<string, { readonly key: string; readonly scope: Scope.Closeable }>()

    const follow = ({ tools: all }: ToolsState) =>
      Effect.gen(function* () {
        const given = new Map(
          all.flatMap((entry) => {
            const tool = givenOf(entry)
            return tool === null ? [] : [[tool.name, { tool, key: keyOf(tool) }] as const]
          }),
        )
        for (const [name, one] of held) {
          if (given.get(name)?.key === one.key) continue
          held.delete(name)
          yield* Scope.close(one.scope, Exit.void)
        }
        for (const [name, { tool, key }] of given) {
          if (held.has(name)) continue
          const scope = yield* Scope.fork(parent)
          const done = yield* sessionTools
            .registerMade(tool.made, behaviourOf(tool, { catalog, scripts }))
            .pipe(Scope.provide(scope), Effect.exit)
          if (Exit.isSuccess(done)) held.set(name, { key, scope })
          else {
            yield* Scope.close(scope, Exit.void)
            yield* Effect.logWarning(
              `The MCP Tool ${name} could not be given to sessions.`,
              done.cause,
            )
          }
        }
      })

    yield* tools.changes.pipe(Stream.runForEach(follow), Effect.forkScoped)
  }),
)
