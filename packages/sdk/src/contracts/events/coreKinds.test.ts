import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CatalogRegistry, copyIssues } from "../../i18n/index.ts"
import { coreCatalogs } from "../index.ts"
import { RunStatus } from "../runs/Run.ts"
import { FlatRecordType } from "../values/FieldType.ts"
import {
  COLLISION_CLEARED_EVENT,
  COLLISION_STARTED_EVENT,
  CORE_EVENT_KINDS,
  CORE_EVENTS_OWNER,
  coreEventKindOf,
} from "./coreKinds.ts"
import { EventKind, isEventName } from "./Event.ts"
import { EventsMessages } from "./messages.ts"

describe("the core's kinds of events", () => {
  it("are declared kinds of the core, each named once", () => {
    const names = CORE_EVENT_KINDS.map((kind) => kind.name)
    assert.strictEqual(new Set(names).size, names.length)
    for (const kind of CORE_EVENT_KINDS) {
      assert.isTrue(Schema.is(EventKind)(kind), kind.name)
      assert.isTrue(Schema.is(FlatRecordType)(kind.data), kind.name)
      assert.isTrue(isEventName(kind.name), kind.name)
      assert.strictEqual(kind.owner, CORE_EVENTS_OWNER)
      assert.isTrue(kind.name.startsWith(`${CORE_EVENTS_OWNER}.`), kind.name)
      // A core kind is about a run or a session, never about a row of a store.
      assert.isUndefined(kind.entity)
    }
  })

  it("are those of a run, of a session, of a workspace, of a space and of the clock, and nothing a script would record", () => {
    const groups = new Set(CORE_EVENT_KINDS.map((kind) => kind.name.split(".")[1]))
    assert.deepStrictEqual([...groups].sort(), ["clock", "run", "session", "space", "workspace"])
    assert.deepStrictEqual(coreEventKindOf("core.clock.slept")?.data, {
      record: { from: "number", to: "number" },
      required: ["from", "to"],
    })
  })

  it("say a collision by references, counts and paths, one event for both sides", () => {
    const started = coreEventKindOf(COLLISION_STARTED_EVENT)
    const cleared = coreEventKindOf(COLLISION_CLEARED_EVENT)
    assert.deepStrictEqual(started?.data.required, ["collision", "workspace", "a", "b", "files"])
    assert.deepStrictEqual(cleared?.data.record.reason, { choice: ["resolved", "gone"] })
    assert.include(cleared?.data.required ?? [], "reason")
    assert.deepStrictEqual(started?.data.record.paths, { list: "string" })
  })

  it("require only fields they declare", () => {
    for (const kind of CORE_EVENT_KINDS) {
      for (const required of kind.data.required ?? []) {
        assert.isTrue(Object.hasOwn(kind.data.record, required), `${kind.name}: ${required}`)
      }
    }
  })

  it("say a run by its status, and a session by reference only", () => {
    const failed = coreEventKindOf("core.run.failed")
    assert.deepStrictEqual(failed?.data.record.status, { choice: [...RunStatus.literals] })
    assert.deepStrictEqual(failed?.data.required, ["run", "action", "actionKind", "status"])
    const texts = ["text", "markdown"]
    for (const kind of CORE_EVENT_KINDS.filter((one) => one.name.startsWith("core.session."))) {
      assert.include(kind.data.required ?? [], "session")
      for (const [field, type] of Object.entries(kind.data.record)) {
        assert.isFalse(texts.includes(type as string), `${kind.name}: ${field}`)
      }
    }
  })

  it("finds a core kind by its name, and none for another owner's", () => {
    assert.strictEqual(coreEventKindOf("core.session.waiting")?.name, "core.session.waiting")
    assert.isUndefined(coreEventKindOf("core.session.unknown"))
    assert.isUndefined(coreEventKindOf("forge.run.failed"))
  })

  it("have a label each, all different, in a catalog that follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(EventsMessages), [])
    const unknown: Array<string> = []
    const registry = new CatalogRegistry({ warn: (message) => unknown.push(message) })
    for (const catalog of coreCatalogs) registry.register(catalog)
    const labels = CORE_EVENT_KINDS.map((kind) => registry.render(kind.label, "en"))
    assert.deepStrictEqual(unknown, [])
    assert.strictEqual(new Set(labels).size, labels.length)
    // Every label of the catalog names a kind: none is left behind by a kind that went.
    const labelled = Object.keys(EventsMessages.messages.en).filter((key) =>
      key.startsWith("kind."),
    )
    assert.deepStrictEqual(
      labelled.map((key) => `core.${key.slice("kind.".length)}`).sort(),
      CORE_EVENT_KINDS.map((kind) => kind.name).sort(),
    )
  })
})
