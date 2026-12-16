import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  PAGE_CONTEXT_LIST_MAX,
  PAGE_CONTEXT_TEXT_MAX,
  PageContext,
  type PageContextPart,
  pageField,
} from "../contracts/index.ts"
import { createPageContextRegistry, mergePageContext } from "./pageContext.ts"

const route = { pattern: "/sessions/:id", title: "Sessions" }

describe("mergePageContext", () => {
  it("puts the page parts first, merged by owner, then the others as they came", () => {
    const merged = mergePageContext({
      path: "/sessions/abc",
      route,
      parts: [
        { owner: "core", kind: "dialog", fields: { title: pageField.written("Rename") } },
        { owner: "core", kind: "page", fields: { page: pageField.technical("session") } },
        null,
        { owner: "core", kind: "page", fields: { session: pageField.technical("abc") } },
        { owner: "core", kind: "dialog", fields: { title: pageField.written("Confirm") } },
      ],
    })
    assert.deepStrictEqual(merged, {
      version: 1,
      path: "/sessions/abc",
      route: "/sessions/:id",
      title: "Sessions",
      parts: [
        {
          owner: "core",
          kind: "page",
          fields: { page: pageField.technical("session"), session: pageField.technical("abc") },
        },
        { owner: "core", kind: "dialog", fields: { title: pageField.written("Rename") } },
        { owner: "core", kind: "dialog", fields: { title: pageField.written("Confirm") } },
      ],
    })
  })

  it("keeps the page parts of each owner apart, the later winning a field both give", () => {
    const merged = mergePageContext({
      path: "/p/x",
      route: null,
      parts: [
        { owner: "x", kind: "page", fields: { tab: pageField.technical("one") } },
        { owner: "core", kind: "page", fields: { page: pageField.technical("frame") } },
        { owner: "x", kind: "page", fields: { tab: pageField.technical("two") } },
      ],
    })
    assert.deepStrictEqual(
      merged.parts.map((part) => [part.owner, part.fields.tab?.value ?? null]),
      [
        ["x", "two"],
        ["core", null],
      ],
    )
    assert.strictEqual(merged.route, null)
    assert.strictEqual(merged.title, "")
  })

  it("never lets a secret in, and cuts long texts and lists", () => {
    const long = "a".repeat(PAGE_CONTEXT_TEXT_MAX + 20)
    const rows = Array.from({ length: PAGE_CONTEXT_LIST_MAX + 5 }, (_, at) => `T-${at}`)
    const merged = mergePageContext({
      path: "/",
      route,
      parts: [
        {
          owner: "core",
          kind: "form",
          fields: {
            token: { value: "hunter2", sensitivity: "secret" },
            note: pageField.written(long),
            rows: pageField.reference(rows),
            count: pageField.technical(rows.length),
          },
        },
      ],
    })
    const [form] = merged.parts
    assert.deepStrictEqual(Object.keys(form?.fields ?? {}), ["note", "rows", "count"])
    assert.strictEqual(String(form?.fields.note?.value).length, PAGE_CONTEXT_TEXT_MAX)
    assert.strictEqual(
      (form?.fields.rows?.value as ReadonlyArray<string> | undefined)?.length,
      PAGE_CONTEXT_LIST_MAX,
    )
    assert.strictEqual(form?.fields.count?.value, rows.length)
    // What it gives is a valid page context, as whoever keeps one stores it.
    assert.isTrue(Schema.is(PageContext)(merged))
  })
})

describe("createPageContextRegistry", () => {
  it("reads its describers on demand, and forgets one once removed", () => {
    const registry = createPageContextRegistry()
    let filter = "bug"
    const page: PageContextPart = {
      owner: "core",
      kind: "page",
      fields: { page: pageField.technical("sessions") },
    }
    const pageEntry = registry.add(() => page)
    const list = registry.add(() => ({
      owner: "core",
      kind: "targetList",
      fields: { filter: pageField.written(filter) },
    }))
    const shown = registry.setRoute(route)
    filter = "fix"
    const read = registry.read("/sessions")
    assert.deepStrictEqual(
      read.parts.map((part) => part.kind),
      ["page", "targetList"],
    )
    assert.strictEqual(read.parts[1]?.fields.filter?.value, "fix")
    assert.strictEqual(read.route, "/sessions/:id")
    list.remove()
    shown.remove()
    pageEntry.changed()
    const after = registry.read("/")
    assert.deepStrictEqual(
      after.parts.map((part) => part.kind),
      ["page"],
    )
    assert.strictEqual(after.route, null)
  })

  it("takes the last route set, and the one before once it goes", () => {
    const registry = createPageContextRegistry()
    registry.setRoute({ pattern: "/a", title: "A" })
    const second = registry.setRoute({ pattern: "/b", title: "B" })
    assert.strictEqual(registry.read("/b").route, "/b")
    second.remove()
    assert.strictEqual(registry.read("/a").route, "/a")
  })

  it("tells its listeners when a describer comes, changes or goes, until they stop", () => {
    const registry = createPageContextRegistry()
    let told = 0
    const stop = registry.subscribe(() => {
      told += 1
    })
    const entry = registry.add(() => null)
    entry.changed()
    entry.remove()
    entry.remove()
    stop()
    registry.add(() => null)
    assert.strictEqual(told, 3)
  })

  it("leaves out a describer that throws", () => {
    const registry = createPageContextRegistry()
    registry.add(() => {
      throw new Error("gone")
    })
    registry.add(() => ({ owner: "core", kind: "page", fields: {} }))
    assert.deepStrictEqual(
      registry.read("/").parts.map((part) => part.kind),
      ["page"],
    )
  })
})
