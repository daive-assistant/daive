import { type ActionDef, literal, WORKSPACE_KIND } from "@daive/sdk/contracts"
import {
  Catalog,
  defineServerPlugin,
  operation,
  type RunScope,
  SessionTools,
  type ToolRun,
  targetKind,
} from "@daive/sdk/server"
import { Effect, Exit, Layer, Ref, Scope, Stream } from "effect"
import { ToolMaker } from "../shared/plugin.ts"
import { ToolMakerRpcs } from "../shared/rpcs.ts"

/** The actions of the kind `made`, on a workspace. */
const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs:
    name === "say"
      ? [
          { name: "word", type: "string", label: literal("Word") },
          {
            name: "tone",
            type: { choice: ["calm", "loud"] },
            label: literal("Tone"),
            default: "calm",
          },
        ]
      : [],
  outputs:
    name === "say"
      ? [{ name: "said", type: "string", label: literal("Said"), description: "What was said." }]
      : [],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: name === "post" ? "external" : "read",
  issues: [],
})

const inputOf = (scope: RunScope, name: string) =>
  String(scope.inputs.find((input) => input.name === name)?.value)

/**
 * `say` gives back its word; `hang` never ends; `post` writes, which asks me; `outside` reads text
 * written outside; `open` opens a session and works until it is stopped.
 */
const bodies: Readonly<Record<string, (scope: RunScope) => Effect.Effect<void>>> = {
  say: (scope) =>
    Effect.andThen(
      scope.log("Saying it."),
      scope.output("said", `${inputOf(scope, "word")} (${inputOf(scope, "tone")})`),
    ),
  hang: () => Effect.never,
  post: (scope) =>
    scope.call({ function: "tool-maker.post", inputs: {} }).pipe(
      Effect.andThen(scope.log("Posted.")),
      Effect.catch(({ message }) => scope.log(`Not posted: ${message}`)),
    ),
  outside: (scope) => scope.markOutside,
  open: (scope) => Effect.andThen(Effect.orDie(scope.openSession({})), Effect.never),
}

/** What `post` makes. */
const thingKind = targetKind<{ readonly id: string }>({
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({ id, label: id, title: id, url: null, href: null, name: id }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Nowhere", reason: literal("A thing is in no workspace.") }),
})

/** A write: a run's body that calls it asks me. */
const post = operation<null>({
  id: "post",
  kind: "thing",
  targetless: true,
  label: literal("Post"),
  description: "Posts.",
  inputs: [],
  outputs: [],
  effect: "write",
  trust: "own",
  run: () => Effect.succeed({}),
})

const Kind = Layer.effectDiscard(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind(thingKind)
    yield* catalog.registerFunction(post)
    yield* catalog.registerActionKind({
      kind: "made",
      label: literal("Made"),
      definitions: Stream.concat(Stream.make(Object.keys(bodies).map(definitionOf)), Stream.never),
      start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
    })
  }),
)

const Handlers = ToolMakerRpcs.toLayer(
  Effect.gen(function* () {
    const tools = yield* SessionTools
    const layer = yield* Effect.scope
    const made = yield* Ref.make<ReadonlyMap<string, Scope.Closeable>>(new Map())
    const ends = yield* Ref.make<ReadonlyArray<ToolRun>>([])
    const unmake = (name: string) =>
      Effect.gen(function* () {
        const scope = (yield* Ref.get(made)).get(name)
        if (scope !== undefined) yield* Scope.close(scope, Exit.void)
        yield* Ref.update(made, (all) => new Map([...all].filter(([key]) => key !== name)))
      })
    return ToolMakerRpcs.of({
      Make: ({ name, description, inputs, subject, timeoutSeconds }) =>
        Effect.gen(function* () {
          yield* unmake(name)
          const scope = yield* Scope.fork(layer)
          yield* tools
            .registerMade(
              { name, description, inputs },
              {
                everywhere: true,
                offered: true,
                label: literal(`Uses ${name}`),
                handler: (args, call) =>
                  Effect.gen(function* () {
                    if (call.launch === undefined) return yield* Effect.die("no launch")
                    const end = yield* call.launch({
                      subject,
                      inputs: args,
                      ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
                    })
                    yield* Ref.update(ends, (all) => [...all, end])
                    return end.forModel
                  }),
              },
            )
            .pipe(Scope.provide(scope))
          yield* Ref.update(made, (all) => new Map([...all, [name, scope]]))
        }),
      Unmake: ({ name }) => unmake(name),
      Ends: () => Ref.get(ends),
    })
  }),
)

const Declared = Layer.effectDiscard(
  Effect.flatMap(SessionTools, (tools) =>
    tools.register(ToolMaker.tools.declared, { handler: () => Effect.succeed("declared") }),
  ),
)

/** A test plugin of the core: tools the person makes, and what they launch. */
export default defineServerPlugin(ToolMaker, {
  layer: Layer.mergeAll(Handlers, Kind, Declared),
})
