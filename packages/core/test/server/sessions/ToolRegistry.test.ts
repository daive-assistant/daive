import { sessionTool } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Schema, Scope, Stream } from "effect"
import { redirectsOf, ToolRegistry } from "../../../src/server/sessions/index.ts"

const greet = (overrides: Partial<Parameters<typeof sessionTool>[0]> = {}) =>
  sessionTool({
    name: "greet",
    description: "Greets someone.",
    parameters: Schema.Struct({ who: Schema.String }),
    handler: ({ who }) => Effect.succeed(`hello ${who}`),
    ...overrides,
  } as Parameters<typeof sessionTool>[0])

const withRegistry = <A, E>(body: (registry: ToolRegistry["Service"]) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    return yield* body(yield* ToolRegistry)
  }).pipe(Effect.provide(ToolRegistry.layer), Effect.scoped)

describe("the revision of the tools given to the sessions", () => {
  it.effect("stays when a tool comes back with another handler only", () =>
    withRegistry((registry) =>
      Effect.gen(function* () {
        const first = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.register("hello", greet())
            return yield* registry.revision
          }),
        )
        const gone = yield* registry.revision
        assert.notStrictEqual(first, gone)

        const again = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.register(
              "hello",
              greet({ handler: () => Effect.succeed("hi") } as never),
            )
            return yield* registry.revision
          }),
        )
        assert.strictEqual(again, first)
      }),
    ),
  )

  it.effect("moves when a description, a parameter or `everywhere` changes", () =>
    withRegistry((registry) =>
      Effect.gen(function* () {
        const revisionWith = (tool: ReturnType<typeof greet>) =>
          Effect.scoped(
            Effect.gen(function* () {
              yield* registry.register("hello", tool)
              return yield* registry.revision
            }),
          )
        const base = yield* revisionWith(greet())
        const described = yield* revisionWith(greet({ description: "Says hello." }))
        const parameter = yield* revisionWith(
          greet({
            parameters: Schema.Struct({ who: Schema.String, loud: Schema.Boolean }),
            handler: () => Effect.succeed("x"),
          } as never),
        )
        const everywhere = yield* revisionWith(greet({ everywhere: true }))
        assert.strictEqual(new Set([base, described, parameter, everywhere]).size, 4)
      }),
    ),
  )

  it.effect("moves with the rules and the Claude Code folders, and returns with them gone", () =>
    withRegistry((registry) =>
      Effect.gen(function* () {
        const empty = yield* registry.revision
        const ruled = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.registerRules("hello", Effect.succeed(["Read(//a/**)"]))
            return yield* registry.revision
          }),
        )
        const folder = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.registerClaudePlugin("hello", "/p/hello/claude")
            return yield* registry.revision
          }),
        )
        assert.strictEqual(new Set([empty, ruled, folder]).size, 3)
        assert.strictEqual(yield* registry.revision, empty)
      }),
    ),
  )

  it.effect("keeps the folder of the version that came last, however late the other closes", () =>
    withRegistry((registry) =>
      Effect.scoped(
        Effect.gen(function* () {
          const old = yield* Scope.make()
          yield* registry.registerClaudePlugin("hello", "/p/hello/claude").pipe(Scope.provide(old))
          yield* registry.registerClaudePlugin("hello", "/p/hello/claude")
          yield* Scope.close(old, Exit.void)
          assert.deepStrictEqual(yield* registry.claudePlugins, ["/p/hello/claude"])
        }),
      ),
    ),
  )

  it.effect("does not depend on the order the tools come in", () =>
    withRegistry((registry) =>
      Effect.gen(function* () {
        const other = greet({ name: "wave" })
        const one = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.register("hello", greet())
            yield* registry.register("hello", other)
            return yield* registry.revision
          }),
        )
        const two = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* registry.register("hello", other)
            yield* registry.register("hello", greet())
            return yield* registry.revision
          }),
        )
        assert.strictEqual(one, two)
      }),
    ),
  )

  it.effect("keeps `toolChanges` a count of registrations, a swapped handler included", () =>
    withRegistry((registry) =>
      Effect.gen(function* () {
        yield* Effect.scoped(registry.register("hello", greet()))
        yield* Effect.scoped(registry.register("hello", greet()))
        const [count] = yield* registry.toolChanges.pipe(Stream.take(1), Stream.runCollect)
        assert.strictEqual(count, 4)
      }),
    ),
  )
})

describe("a tool of the sessions I opened myself", () => {
  it.effect("is given only when the session is mine, never by its name", () =>
    withRegistry((registry) =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* registry.register("core", greet({ name: "find_actions" }), "mine")
          yield* registry.register("hello", greet())
          const names = (tools: ReadonlyArray<{ readonly name: string }>) =>
            tools.map((tool) => tool.name)
          assert.deepStrictEqual(
            names(yield* registry.toolsFor(["hello_greet"], undefined, true)),
            ["core_find_actions", "hello_greet"],
          )
          assert.deepStrictEqual(
            names(yield* registry.toolsFor(["core_find_actions", "hello_greet"])),
            ["hello_greet"],
          )
          assert.deepStrictEqual(
            names(yield* registry.toolsFor([], ["core_find_actions"], true)),
            [],
          )
        }),
      ),
    ),
  )
})

describe("the redirects of Claude Code's own tools", () => {
  it("joins the reasons of one tool, the core's first, and groups the tools of one reason", () => {
    assert.deepStrictEqual(
      redirectsOf([
        { owner: "repeats", tools: ["CronCreate", "ScheduleWakeup"], reason: "Launch it." },
        { owner: "core", tools: ["ScheduleWakeup", "CronCreate"], reason: "Sleep instead." },
        { owner: "web", tools: ["WebFetch"], reason: null },
        { owner: "other", tools: ["Monitor"], reason: "Watch elsewhere." },
      ]),
      [
        { tools: ["ScheduleWakeup", "CronCreate"], reason: "Sleep instead. Launch it." },
        { tools: ["Monitor"], reason: "Watch elsewhere." },
      ],
    )
    assert.deepStrictEqual(redirectsOf([{ owner: "core", tools: ["X"], reason: null }]), [])
  })

  it.effect(
    "are read with the session's tools, until their scope closes, a defect saying nothing",
    () =>
      withRegistry((registry) =>
        Effect.gen(function* () {
          const empty = yield* registry.revision
          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* registry.registerRedirect("core", {
                tools: ["CronCreate"],
                say: (given) => (given.has("core_sleep_until") ? "Sleep instead." : null),
              })
              yield* registry.registerRedirect("broken", {
                tools: ["CronCreate"],
                say: () => {
                  throw new Error("no")
                },
              })
              assert.notStrictEqual(yield* registry.revision, empty)
              assert.deepStrictEqual(yield* registry.redirects(new Set(["core_sleep_until"])), [
                { tools: ["CronCreate"], reason: "Sleep instead." },
              ])
              assert.deepStrictEqual(yield* registry.redirects(new Set()), [])
            }),
          )
          assert.deepStrictEqual(yield* registry.redirects(new Set(["core_sleep_until"])), [])
          assert.strictEqual(yield* registry.revision, empty)
        }),
      ),
  )
})
