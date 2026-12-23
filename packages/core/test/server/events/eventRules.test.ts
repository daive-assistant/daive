import {
  customEventName,
  type DaiveEvent,
  EVENT_LIMITS,
  type EventKind,
  isTextKey,
  type Text,
  viewOf,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  atOfEventId,
  dayOf,
  dayOfFile,
  declarationProblem,
  duplicateIn,
  eventIdOf,
  eventsAbout,
  eventsAfter,
  firstKeptDay,
  isKept,
  keptKeys,
  keyIndexOf,
  kindRefusal,
  namespaceRefusal,
  nextEventAt,
  refusalOf,
  scrubValue,
} from "../../../src/server/events/domain/events.ts"

const DAY = 24 * 60 * 60_000

const event = (patch: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id: "e1",
  name: "forge.alert.raised",
  at: Date.UTC(2026, 11, 13, 10),
  source: { owner: "watch", ref: "view:alerts" },
  data: { link: "https://forge.example.invalid/1" },
  trust: "own",
  ...patch,
})

/** The key of a refusal's text: tests assert on keys, never on sentences. */
const keyOf = (text: Text | null | undefined) =>
  text !== null && text !== undefined && isTextKey(text) ? text.key : null

describe("an event's day", () => {
  it("names its file, in UTC", () => {
    assert.strictEqual(dayOf(Date.UTC(2026, 11, 13, 23, 59)), "20261213")
    assert.strictEqual(dayOfFile("20261213.jsonl"), "20261213")
    assert.strictEqual(dayOfFile("notes.txt"), null)
  })

  it("is kept 30 days", () => {
    const now = Date.UTC(2026, 11, 13)
    assert.isTrue(isKept(event({ at: now - EVENT_LIMITS.keptDays * DAY }), now))
    assert.isFalse(isKept(event({ at: now - EVENT_LIMITS.keptDays * DAY - 1 }), now))
    assert.strictEqual(firstKeptDay(now), "20261113")
  })
})

describe("a new event", () => {
  it("needs lower-case words joined by dots, a short key and small data", () => {
    assert.isNull(refusalOf({ name: "forge.alert.raised", data: {} }))
    assert.isNull(refusalOf({ name: "deploy", data: {}, key: "v1" }))
    assert.isNull(refusalOf({ name: "forge.merge_request.pipelineFailed", data: {} }))
    assert.isNull(refusalOf({ name: "custom.buildFinished", data: {} }))
    assert.strictEqual(
      keyOf(refusalOf({ name: "Forge.Alert", data: {} })),
      "core.events.refused.name",
    )
    assert.strictEqual(
      keyOf(refusalOf({ name: "forge..alert", data: {} })),
      "core.events.refused.name",
    )
    assert.strictEqual(keyOf(refusalOf({ name: "", data: {} })), "core.events.refused.name")
    assert.strictEqual(
      keyOf(refusalOf({ name: "a", data: {}, key: "k".repeat(EVENT_LIMITS.key + 1) })),
      "core.events.refused.key",
    )
    assert.strictEqual(
      keyOf(refusalOf({ name: "a", data: { text: "x".repeat(EVENT_LIMITS.dataBytes) } })),
      "core.events.refused.data",
    )
  })

  it("duplicates the last one of its name and key, never one without a key", () => {
    const index = keyIndexOf([
      event({ id: "1", key: "a" }),
      event({ id: "2", key: "b" }),
      event({ id: "3", key: "a" }),
      event({ id: "4" }),
    ])
    assert.strictEqual(duplicateIn(index, "forge.alert.raised", "a")?.id, "3")
    assert.isUndefined(duplicateIn(index, "other.name", "a"))
    assert.isUndefined(duplicateIn(index, "forge.alert.raised", undefined))
    assert.isUndefined(duplicateIn(index, "forge.alert.raised", ""))
  })

  it("is a duplicate while the one before is kept, and only then", () => {
    const now = Date.UTC(2026, 11, 13)
    const index = keyIndexOf([
      event({ id: "old", key: "a", at: now - EVENT_LIMITS.keptDays * DAY - 1 }),
      event({ id: "new", key: "b", at: now - DAY }),
    ])
    const kept = keptKeys(index, now)
    assert.isUndefined(duplicateIn(kept, "forge.alert.raised", "a"))
    assert.strictEqual(duplicateIn(kept, "forge.alert.raised", "b")?.id, "new")
  })

  it("has its own moment, after the last one's when the clock has not moved on", () => {
    assert.strictEqual(nextEventAt(10, 5), 10)
    assert.strictEqual(nextEventAt(10, 10), 11)
    assert.strictEqual(nextEventAt(10, 12), 13)
  })

  it("has every string of its data scrubbed, deep, the rest kept", () => {
    const scrub = (text: string) => text.replaceAll("s3cret", "[secret]")
    assert.deepStrictEqual(
      scrubValue({ a: "x s3cret", b: [1, "s3cret", { c: "s3cret" }], d: true, e: null }, scrub),
      { a: "x [secret]", b: [1, "[secret]", { c: "[secret]" }], d: true, e: null },
    )
  })
})

describe("a custom event's name", () => {
  it("takes the custom namespace once", () => {
    assert.strictEqual(customEventName("build.finished"), "custom.build.finished")
    assert.strictEqual(customEventName("custom.buildFinished"), "custom.buildFinished")
  })
})

describe("the view of the events", () => {
  it("gives the newest that pass first, how many pass, and every name kept", () => {
    const all = [
      event({ id: "1", at: 1 }),
      event({ id: "2", at: 2, name: "deps.major", source: { owner: "watch", ref: "view:deps" } }),
      event({ id: "3", at: 3 }),
      event({ id: "4", at: 4, source: { owner: "other" } }),
    ]
    const view = viewOf(all, { owner: "watch", ref: "view:alerts", limit: 1 })
    assert.deepStrictEqual(
      view.events.map((one) => one.id),
      ["3"],
    )
    assert.strictEqual(view.total, 2)
    const alert = view.names.find((one) => one.name === "forge.alert.raised")
    assert.strictEqual(alert?.count, 3)
    assert.deepStrictEqual([...(alert?.owners ?? [])].sort(), ["other", "watch"])
    assert.strictEqual(viewOf(all, { names: ["deps.major"] }).total, 1)
  })

  it("narrows to one entity", () => {
    const mr = { kind: "forge.merge_request", id: "7" }
    const all = [
      event({ id: "1", at: 1, entity: mr }),
      event({ id: "2", at: 2, entity: { kind: "forge.merge_request", id: "8" } }),
      event({ id: "3", at: 3 }),
    ]
    assert.deepStrictEqual(
      viewOf(all, { entity: mr }).events.map((one) => one.id),
      ["1"],
    )
  })
})

const kind = (patch: Partial<EventKind> = {}): EventKind => ({
  name: "forge.view.read",
  owner: "forge",
  label: { literal: "A view was read" },
  description: "A view of the forge was read.",
  data: { record: { view: "string", count: "number" }, required: ["view"] },
  version: 2,
  ...patch,
})

describe("who records an event", () => {
  it("is its owner, or anyone for a custom one", () => {
    assert.isNull(namespaceRefusal("forge.view.read", "forge"))
    assert.isNull(namespaceRefusal("core.session.waiting", "core"))
    assert.isNull(namespaceRefusal("custom.build.finished", "forge"))
    assert.isNull(namespaceRefusal("custom.buildFinished", "core"))
    assert.strictEqual(
      keyOf(namespaceRefusal("core.session.waiting", "forge")),
      "core.events.refused.namespace",
    )
    assert.strictEqual(
      keyOf(namespaceRefusal("other.alert.raised", "forge")),
      "core.events.refused.namespace",
    )
  })
})

describe("an event against its kind", () => {
  it("is refused undeclared, unless it is a custom one", () => {
    assert.strictEqual(
      keyOf(kindRefusal("forge.view.read", null, {})?.message),
      "core.events.refused.undeclared",
    )
    assert.isNull(kindRefusal("custom.build.finished", null, { anything: [1, "two"] }))
    // An untyped custom event may be about anything.
    assert.isNull(kindRefusal("custom.build.finished", null, {}, { kind: "forge.x", id: "1" }))
  })

  it("follows its kind's fields, a missing required one or a wrong type said with where", () => {
    assert.isNull(kindRefusal("forge.view.read", kind(), { view: "mine", count: 5 }))
    // A field the kind does not name passes: a kind only gains fields.
    assert.isNull(kindRefusal("forge.view.read", kind(), { view: "mine", extra: true }))
    const missing = kindRefusal("forge.view.read", kind(), { count: 5 })
    assert.strictEqual(keyOf(missing?.message), "core.events.refused.dataShape")
    assert.strictEqual(missing?.issues?.[0]?.at?.startsWith("data"), true)
    const wrong = kindRefusal("forge.view.read", kind(), { view: "mine", count: "many" })
    assert.strictEqual(wrong?.issues?.[0]?.at, "data.count")
  })

  it("is about the kind of entity its kind names, and about none when it names none", () => {
    const about = kind({ name: "forge.merge_request.merged", entity: "forge.merge_request" })
    const mr = { kind: "forge.merge_request", id: "7" }
    assert.isNull(kindRefusal(about.name, about, { view: "x" }, mr))
    assert.strictEqual(
      keyOf(kindRefusal(about.name, about, { view: "x" })?.message),
      "core.events.refused.entity",
    )
    assert.strictEqual(
      keyOf(
        kindRefusal(about.name, about, { view: "x" }, { kind: "forge.pipeline", id: "1" })?.message,
      ),
      "core.events.refused.entity",
    )
    assert.strictEqual(
      keyOf(kindRefusal("forge.view.read", kind(), { view: "x" }, mr)?.message),
      "core.events.refused.entity",
    )
  })
})

describe("a declaration of kinds", () => {
  it("is refused with a bad, foreign or repeated name", () => {
    assert.isNull(declarationProblem("forge", [kind()]))
    assert.match(declarationProblem("forge", [kind({ name: "Forge.X" })]) ?? "", /no valid name/)
    assert.match(
      declarationProblem("forge", [kind({ name: "other.x", owner: "forge" })]) ?? "",
      /outside its namespace/,
    )
    assert.match(declarationProblem("forge", [kind(), kind()]) ?? "", /twice/)
  })
})

describe("what a listener reads after its cursor", () => {
  it("starts after the cursor's event, or after its moment when it is no longer held", () => {
    const held = [event({ id: "1", at: 1 }), event({ id: "2", at: 2 }), event({ id: "3", at: 2 })]
    assert.deepStrictEqual(
      eventsAfter(held, null).map((one) => one.id),
      ["1", "2", "3"],
    )
    assert.deepStrictEqual(
      eventsAfter(held, { at: 2, id: "2" }).map((one) => one.id),
      ["3"],
    )
    assert.deepStrictEqual(
      eventsAfter(held, { at: 1, id: "gone" }).map((one) => one.id),
      ["2", "3"],
    )
  })

  it("reads what came in the same moment after an event no longer held", () => {
    // The cursor's event left the memory (older than every held one): the events of its very
    // millisecond still held came after it, never dropped.
    const at = Date.UTC(2026, 11, 14, 9, 30)
    const gone = eventIdOf(at, "0000aaaa")
    const held = [event({ id: "2", at }), event({ id: "3", at: at + 1 })]
    assert.deepStrictEqual(
      eventsAfter(held, { at, id: gone }).map((one) => one.id),
      ["2", "3"],
    )
    // A moment alone (the very first start) reads what came after it.
    assert.deepStrictEqual(
      eventsAfter(held, { at, id: "" }).map((one) => one.id),
      ["3"],
    )
  })
})

describe("an event's id", () => {
  it("tells when it was recorded, for a lookup in its day's file", () => {
    const at = Date.UTC(2026, 11, 14, 9, 30)
    assert.strictEqual(atOfEventId(eventIdOf(at, "1a2b3c4d-rest")), at)
    assert.strictEqual(eventIdOf(at, "1a2b3c4d-rest"), `ev-${at.toString(36)}-1a2b3c4d`)
    assert.isNull(atOfEventId("e1"))
    assert.isNull(atOfEventId("ev--x"))
  })
})

describe("the events about an entity", () => {
  it("are its own, the newest first, as many as asked, past what a page shows", () => {
    const row = { kind: "forge.issue", id: "7" }
    const count = EVENT_LIMITS.page + 100
    const held = Array.from({ length: 2 * count }, (_, n) =>
      event({ id: `e${n}`, entity: n % 2 === 0 ? row : { ...row, id: "8" } }),
    )
    const all = eventsAbout(held, row, 10_000)
    assert.lengthOf(all, count)
    assert.deepStrictEqual([all[0]?.id, all.at(-1)?.id], [`e${2 * count - 2}`, "e0"])
    assert.deepStrictEqual(eventsAbout(held, row, 2), all.slice(0, 2))
    assert.deepStrictEqual(eventsAbout(held, { ...row, kind: "forge.alert" }, 2), [])
  })
})
