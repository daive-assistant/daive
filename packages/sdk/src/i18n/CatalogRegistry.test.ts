import { assert, describe, it } from "@effect/vitest"
import { defineMessages } from "./Catalog.ts"
import { CatalogRegistry } from "./CatalogRegistry.ts"
import { literal, t } from "./Text.ts"
import { Platform, Sessions } from "./testCatalogs.ts"

const registryWith = (...catalogs: ReadonlyArray<Parameters<CatalogRegistry["register"]>[0]>) => {
  const warnings: Array<string> = []
  const registry = new CatalogRegistry({ warn: (message) => warnings.push(message) })
  for (const catalog of catalogs) registry.register(catalog)
  return { registry, warnings }
}

describe("Catalog.text", () => {
  it("builds the wire shape under the catalog's namespace", () => {
    assert.deepStrictEqual(Sessions.text("title"), { key: "core.sessions.title" })
    assert.deepStrictEqual(Sessions.text("unknown", { id: "s_1" }), {
      key: "core.sessions.unknown",
      params: { id: "s_1" },
    })
  })
})

describe("CatalogRegistry", () => {
  it("renders a Text in the reader's language", () => {
    const { registry } = registryWith(Sessions)
    assert.strictEqual(registry.render(Sessions.text("title"), "en"), "Sessions")
    assert.strictEqual(
      registry.render(Sessions.text("unknown", { id: "s_1" }), "en"),
      "Daive does not hold the session s_1.",
    )
  })

  it("finds the keys whose message reads a text, without parameters, in a language", () => {
    const Nav = defineMessages("web.nav", {
      en: { sessions: "Sessions", settings: "Settings", greet: (p: { who: string }) => p.who },
    })
    const { registry } = registryWith(Sessions, Nav)
    assert.deepStrictEqual(registry.keysReading(" Sessions ", "en"), [
      { namespace: "core.sessions", key: "title" },
      { namespace: "web.nav", key: "sessions" },
    ])
    assert.deepStrictEqual(registry.keysReading("Settings", "en"), [
      { namespace: "web.nav", key: "settings" },
    ])
    assert.deepStrictEqual(registry.keysReading("Parameters", "en"), [])
    assert.deepStrictEqual(registry.keysReading("", "en"), [])
  })

  it("renders a literal as is", () => {
    const { registry } = registryWith()
    assert.strictEqual(registry.render(literal("fix-login"), "en"), "fix-login")
  })

  it("renders a nested Text in the same language", () => {
    const { registry } = registryWith(Sessions, Platform)
    const text = Sessions.text("readFailed", {
      what: "team/api!42",
      reason: Platform.text("platform.timeout", { seconds: 30 }),
    })
    assert.strictEqual(
      registry.render(text, "en"),
      "I could not read team/api!42: no answer after 30 s",
    )
    const outside = Sessions.text("readFailed", { what: "x", reason: literal("ECONNRESET") })
    assert.strictEqual(registry.render(outside, "en"), "I could not read x: ECONNRESET")
  })

  it("applies English plurals at 0, 1 and 2", () => {
    const { registry } = registryWith(Sessions)
    const count = (n: number) => Sessions.text("count", { n })
    assert.strictEqual(registry.render(count(0), "en"), "0 open sessions")
    assert.strictEqual(registry.render(count(1), "en"), "1 open session")
    assert.strictEqual(registry.render(count(2), "en"), "2 open sessions")
  })

  it("renders an unknown key as the key, and tells it once", () => {
    const { registry, warnings } = registryWith(Sessions)
    assert.strictEqual(registry.render(t("core.sessions.nope"), "en"), "core.sessions.nope")
    assert.strictEqual(registry.render(t("gitlab.stage.ready"), "en"), "gitlab.stage.ready")
    assert.deepStrictEqual(warnings, [
      "[i18n] unknown text key: core.sessions.nope",
      "[i18n] unknown text key: gitlab.stage.ready",
    ])
  })

  it("renders an unknown key empty and quietly while catalogs are on their way", () => {
    const told: Array<string> = []
    const registry = new CatalogRegistry({ warn: (message) => told.push(message) })
    const release = registry.hold()
    assert.strictEqual(registry.render({ key: "gitlab.stage.ready" }, "en"), "")
    assert.deepStrictEqual(told, [])
    release()
    assert.strictEqual(registry.render({ key: "gitlab.stage.ready" }, "en"), "gitlab.stage.ready")
    assert.deepStrictEqual(told, ["[i18n] unknown text key: gitlab.stage.ready"])
  })

  it("holds only the keys of a namespace when the hold names one", () => {
    const told: Array<string> = []
    const registry = new CatalogRegistry({ warn: (message) => told.push(message) })
    const release = registry.hold("todo")
    const again = registry.hold("todo")
    assert.strictEqual(registry.render({ key: "todo.nav.title" }, "en"), "")
    assert.strictEqual(registry.render({ key: "todo.list.attention.overdue" }, "en"), "")
    assert.strictEqual(registry.render({ key: "todolist.nav" }, "en"), "todolist.nav")
    assert.strictEqual(registry.render({ key: "core.sessions.nope" }, "en"), "core.sessions.nope")
    release()
    release()
    assert.strictEqual(registry.render({ key: "todo.nav.title" }, "en"), "")
    again()
    assert.strictEqual(registry.render({ key: "todo.nav.title" }, "en"), "todo.nav.title")
    assert.deepStrictEqual(told, [
      "[i18n] unknown text key: todolist.nav",
      "[i18n] unknown text key: core.sessions.nope",
      "[i18n] unknown text key: todo.nav.title",
    ])
  })

  it("says whether the catalogs of a Text are registered, those of its nested Texts too", () => {
    const { registry } = registryWith(Sessions)
    const Todo = defineMessages("todo", {
      en: { "notice.overdue.title": "Overdue" },
    })
    const overdue = Todo.text("notice.overdue.title")
    assert.isTrue(registry.hasCatalogsOf(literal("team/api!42")))
    assert.isTrue(registry.hasCatalogsOf(Sessions.text("title")))
    // Its catalog is in but lacks the key: a bug to tell when it renders, not words to wait for.
    assert.isTrue(registry.hasCatalogsOf(t("core.sessions.nope")))
    assert.isFalse(registry.hasCatalogsOf(overdue))
    assert.isFalse(registry.hasCatalogsOf(t("todolist.nav")))
    assert.isFalse(registry.hasCatalogsOf(t("core.sessions.unknown", { id: overdue })))
    const remove = registry.register(Todo)
    assert.isTrue(registry.hasCatalogsOf(overdue))
    assert.isTrue(registry.hasCatalogsOf(t("core.sessions.unknown", { id: overdue })))
    // The plugin is switched off: its catalogs go, and its Texts wait again.
    remove()
    assert.isFalse(registry.hasCatalogsOf(overdue))
  })

  it("does not find a key on the prototype", () => {
    const { registry, warnings } = registryWith(Sessions)
    assert.strictEqual(registry.render(t("core.sessions.toString"), "en"), "core.sessions.toString")
    assert.strictEqual(warnings.length, 1)
  })

  it("looks a key up under its longest registered namespace", () => {
    const { registry } = registryWith(Platform, Sessions)
    assert.strictEqual(
      registry.render(t("core.platform.timeout", { seconds: 5 }), "en"),
      "no answer after 5 s",
    )
    assert.strictEqual(registry.render(t("core.sessions.title"), "en"), "Sessions")
  })

  it("renders the key when a message function throws", () => {
    const Broken = defineMessages("broken", {
      en: { boom: (p: { n: number }) => p.n.toFixed(200) },
    })
    const { registry, warnings } = registryWith(Broken)
    assert.strictEqual(registry.render(Broken.text("boom", { n: 1 }), "en"), "broken.boom")
    assert.strictEqual(warnings.length, 1)
    assert.match(warnings[0] ?? "", /^\[i18n\] the message broken\.boom could not be rendered/)
  })

  it("stops nesting past a depth", () => {
    const { registry } = registryWith(Sessions, Platform)
    let text = literal("bottom")
    for (let i = 0; i < 20; i++) text = Sessions.text("readFailed", { what: "x", reason: text })
    assert.notInclude(registry.render(text, "en"), "bottom")
  })

  it("registers, unregisters and tells its listeners", () => {
    const { registry } = registryWith()
    let calls = 0
    const stop = registry.subscribe(() => calls++)
    const before = registry.version()
    const unregister = registry.register(Sessions)
    assert.isTrue(registry.has("core.sessions"))
    assert.deepStrictEqual(registry.namespaces(), ["core.sessions"])
    assert.notStrictEqual(registry.version(), before)
    unregister()
    unregister()
    assert.isFalse(registry.has("core.sessions"))
    assert.strictEqual(calls, 2)
    stop()
    registry.register(Sessions)
    assert.strictEqual(calls, 2)
  })

  it("prefers the catalog registered last, and falls back to an earlier one", () => {
    const Override = defineMessages("core.sessions", {
      en: { title: "My sessions" },
    })
    const { registry } = registryWith(Sessions)
    const unregister = registry.register(Override)
    assert.strictEqual(registry.render(t("core.sessions.title"), "en"), "My sessions")
    assert.strictEqual(
      registry.render(t("core.sessions.unknown", { id: "a" }), "en"),
      "Daive does not hold the session a.",
    )
    unregister()
    assert.strictEqual(registry.render(t("core.sessions.title"), "en"), "Sessions")
  })

  it("formats a catalog's message without registering it", () => {
    const { registry } = registryWith(Platform)
    assert.strictEqual(
      registry.format(
        Sessions,
        "readFailed",
        { what: "x", reason: t("core.platform.timeout", { seconds: 2 }) },
        "en",
      ),
      "I could not read x: no answer after 2 s",
    )
    assert.isFalse(registry.has("core.sessions"))
  })
})
