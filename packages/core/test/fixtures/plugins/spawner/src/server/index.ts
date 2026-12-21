import { type ActionDef, isEnded, literal, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, ChildEnv, defineServerPlugin, type RunScope, targetKind } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/** A box: a target of its own, published by the plugin, placed in no workspace. */
interface Box {
  readonly id: string
}

const boxKind = targetKind<Box>({
  kind: "box",
  label: literal("Box"),
  plural: literal("Boxes"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({
    id,
    label: `box#${id}`,
    title: `Box ${id}`,
    url: null,
    href: null,
    name: `box-${id}`,
  }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Nowhere", reason: literal("A box is in no workspace.") }),
})

/** Every action of `spawner`: on a workspace, one text output, `name` itself. */
const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: ["behind", "child", "env", "printed", "targets"].map((output) => ({
    name: output,
    type: "string" as const,
    label: literal(output),
    description: output,
    required: false,
  })),
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

/**
 * The kind `spawner`, whose runs tell what they were given:
 * - `who`: who is behind it (`behind`).
 * - `parent`: the same, after launching `who` as its child and waiting for its end (`child`).
 * - `spawn`: the environment a process it starts sees (`env`, as JSON).
 * - `cli`: what the fake program `record` printed, started by its name (`printed`): there only when
 *   the test declares it.
 * - `targets`: the ids of the targets the catalog holds of three kinds, the plugin's own, the
 *   core's and one nobody registered (`targets`, as JSON).
 */
export default defineServerPlugin(definePlugin("spawner", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

      const bodies: Readonly<Record<string, (scope: RunScope) => Effect.Effect<void>>> = {
        who: (scope) => scope.output("behind", scope.behind),
        parent: (scope) =>
          Effect.gen(function* () {
            const child = yield* Effect.orDie(
              scope.children.launch({
                subject: { kind: "spawner", name: "who" },
                targets: [],
                inputs: {},
                place: "parent",
                step: "who#1",
              }),
            )
            yield* Stream.runDrain(
              scope.children.follow(child.id).pipe(Stream.takeUntil((run) => isEnded(run.status))),
            )
            yield* scope.output("behind", scope.behind)
            yield* scope.output("child", child.id)
          }),
        spawn: (scope) =>
          Effect.gen(function* () {
            const printed = yield* Effect.orDie(
              spawner.string(
                ChildProcess.make(
                  "node",
                  ["-e", "process.stdout.write(JSON.stringify(process.env))"],
                  {
                    cwd: scope.cwd,
                    env: childEnv.forScript({ DAIVE_PROBE: "yes" }),
                    extendEnv: false,
                  },
                ),
              ),
            )
            yield* scope.output("env", printed)
          }),
        cli: (scope) =>
          Effect.gen(function* () {
            const printed = yield* Effect.orDie(
              spawner.string(
                ChildProcess.make("record", ["from", "a plugin"], {
                  cwd: scope.cwd,
                  env: childEnv.forScript({}),
                  extendEnv: false,
                }),
              ),
            )
            yield* scope.output("printed", printed)
          }),
        targets: (scope) =>
          Effect.gen(function* () {
            const idsOf = (kind: string) =>
              Effect.map(catalog.targets(kind), (all) => all.map((one) => one.ref.id))
            yield* scope.output(
              "targets",
              JSON.stringify({
                box: yield* idsOf("spawner.box"),
                workspace: yield* idsOf(WORKSPACE_KIND),
                ghost: yield* idsOf("nobody.ghost"),
              }),
            )
          }),
      }

      yield* catalog.registerTargetKind(boxKind)
      yield* catalog.publish(
        "box",
        Stream.concat(
          Stream.make<ReadonlyArray<ReadonlyArray<Box>>>([{ id: "1" }, { id: "2" }]),
          Stream.never,
        ),
      )
      yield* catalog.registerActionKind({
        kind: "spawner",
        label: literal("Spawner"),
        definitions: Stream.concat(
          Stream.make(Object.keys(bodies).map(definitionOf)),
          Stream.never,
        ),
        start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
      })
    }),
  ),
})
