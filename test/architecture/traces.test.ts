import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { sourcesOf } from "./scan.ts"
import { CONTEXTS } from "./server-layers.rules.ts"
import { CONVERTED, SRC, staleMarks, tracesJudged, traceViolations } from "./traces.rules.ts"

describe("the services' spans", () => {
  const sources = sourcesOf(SRC)

  it("read the services of the server", () => {
    assert.isAbove(sources.length, 5)
  })

  it("judge a file of services in every context (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(tracesJudged(sources)), [])
  })

  it("make every public method of a service its Effect.fn", () => {
    assert.deepStrictEqual(
      traceViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })

  it("keep no mark that names no entry of a service any more", () => {
    assert.deepStrictEqual(staleMarks(sources), [])
  })

  it("judge every context of the server", () => {
    assert.deepStrictEqual([...CONVERTED].toSorted(), Object.keys(CONTEXTS).toSorted())
  })
})

describe("the trace rules", () => {
  const check = (text: string, path = `${SRC}/plugins/application/Hosts.ts`) =>
    traceViolations([{ path, text }]).map((v) => v.message)

  it("accept a method that is its Effect.fn, named after the context, the service and the key", () => {
    assert.deepStrictEqual(
      check(`
        const stop = Effect.fn("plugins.Hosts.stop")(function* (id) {})
        return Hosts.of({
          get: Effect.fn("plugins.Hosts.get")(function* (id) { return yield* store.get(id) }),
          stop,
          changes: (filter) => Stream.empty,
          follow: (id) => SubscriptionRef.changes(ref),
          list: Effect.succeed([]),
          all: SubscriptionRef.changes(ref),
        })`),
      [],
    )
  })

  it("reject a method that opens no span", () => {
    assert.deepStrictEqual(check(`return Hosts.of({ get: (id) => Effect.gen(function* () {}) })`), [
      'plugins.Hosts.get is not traced: make it Effect.fn("plugins.Hosts.get")',
    ])
  })

  it("reject a local function handed over by name, and another object's method", () => {
    assert.deepStrictEqual(
      check(`
        const stop = (id: string) => Effect.void
        return Hosts.of({ stop, get: store.get })`),
      [
        'plugins.Hosts.stop is not traced: make it Effect.fn("plugins.Hosts.stop")',
        'plugins.Hosts.get is not traced: make it Effect.fn("plugins.Hosts.get")',
      ],
    )
  })

  it("reject a span named after something else", () => {
    assert.deepStrictEqual(
      check(`return Hosts.of({ get: Effect.fn("Hosts.get")(function* () {}) })`),
      ['plugins.Hosts.get is traced as "Hosts.get": name it "plugins.Hosts.get"'],
    )
  })

  it("reject a method shorthand and a spread", () => {
    assert.deepStrictEqual(check(`return Hosts.of({ get(id) { return Effect.void } })`), [
      'plugins.Hosts.get is a method: make it Effect.fn("plugins.Hosts.get")',
    ])
    assert.match(check(`return Hosts.of({ ...others })`)[0] ?? "", /spread/)
  })

  it("reject a service its layer builds without .of", () => {
    assert.match(
      check(`static readonly layer = Layer.effect(Hosts, Effect.succeed({ get: () => 1 }))`)[0] ??
        "",
      /Hosts\.of/,
    )
  })

  it("judge a file kept flat in its context as a service, and not a domain, a port nor an rpc", () => {
    const untraced = `return Home.of({ file: (name) => Effect.void })`
    assert.strictEqual(check(untraced, `${SRC}/platform/Home.ts`).length, 1)
    assert.deepStrictEqual(check(untraced, `${SRC}/platform/domain/a.ts`), [])
    assert.deepStrictEqual(check(untraced, `${SRC}/platform/rpc/handlers.ts`), [])
    assert.deepStrictEqual(check(untraced, `${SRC}/app/makeApp.ts`), [])
  })

  it("fail a context whose folder does not exist, or holds only tests", () => {
    const tree = [`${SRC}/plugins/application/PluginHost.ts`, `${SRC}/platform/Home.test.ts`].map(
      (path) => ({ path, text: "" }),
    )
    assert.deepStrictEqual(idleRules(tracesJudged(tree, ["plugins"])), [])
    assert.deepStrictEqual(idleRules(tracesJudged(tree, ["plugins", "platform", "gone"])), [
      `the spans of platform (${SRC}/platform, its application and adapters): judged nothing. If what it names moved, name it where it is now`,
      `the spans of gone (${SRC}/gone, its application and adapters): judged nothing. If what it names moved, name it where it is now`,
    ])
  })

  it("judge an adapter as its context", () => {
    assert.deepStrictEqual(
      check(
        `return PluginLoader.of({ load: Effect.fn("platform.PluginLoader.load")(function* () {}) })`,
        `${SRC}/plugins/adapters/DynamicImportLoader.ts`,
      ),
      [
        'plugins.PluginLoader.load is traced as "platform.PluginLoader.load": name it "plugins.PluginLoader.load"',
      ],
    )
  })
})
