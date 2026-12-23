import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import {
  customEventName,
  type DaiveEvent,
  eventKindOf,
  eventOwnerOf,
  isEventName,
  viewOf,
} from "./Event.ts"

const event = (id: string, at: number, more: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id,
  name: "forge.merge_request.pipelineFailed",
  at,
  source: { owner: "forge" },
  data: {},
  trust: "own",
  ...more,
})

describe("an event's name", () => {
  it("is words joined by dots, the first in lower case", () => {
    assert.isTrue(isEventName("forge.merge_request.pipelineFailed"))
    assert.isTrue(isEventName("custom.build-finished"))
    assert.isFalse(isEventName("Forge.ready"))
    assert.isFalse(isEventName("forge..ready"))
    assert.isFalse(isEventName(`forge.${"x".repeat(100)}`))
  })

  it("says its owner, and custom ones are the person's", () => {
    assert.strictEqual(eventOwnerOf("forge.merge_request.ready"), "forge")
    assert.strictEqual(customEventName("build.finished"), "custom.build.finished")
    assert.strictEqual(customEventName("custom.build.finished"), "custom.build.finished")
  })
})

describe("eventKindOf", () => {
  it("names the kind and the entity it is about whole, under the plugin's id", () => {
    const kind = eventKindOf("forge", {
      name: "merge_request.pipelineFailed",
      label: literal("Pipeline failed"),
      description: "The pipeline of a merge request failed.",
      fields: { sha: "string", parent: "string" },
      entity: "merge_request",
      ids: { parent: "merge_request" },
    })
    assert.strictEqual(kind.name, "forge.merge_request.pipelineFailed")
    assert.strictEqual(kind.owner, "forge")
    assert.strictEqual(kind.entity, "forge.merge_request")
    assert.deepStrictEqual(kind.ids, { parent: "forge.merge_request" })
    assert.deepStrictEqual(kind.data, { record: { sha: "string", parent: "string" } })
    assert.strictEqual(kind.version, 1)
  })

  it("leaves a kind that is about no entity without one", () => {
    const kind = eventKindOf("forge", {
      name: "synced",
      label: literal("Synced"),
      description: "A read ended.",
    })
    assert.isFalse("entity" in kind || "ids" in kind)
    assert.deepStrictEqual(kind.data, { record: {} })
  })
})

describe("viewOf", () => {
  const about = { kind: "forge.merge_request", id: "7" }
  const events = [
    event("a", 1, { entity: about }),
    event("b", 2, { entity: { kind: "forge.merge_request", id: "8" } }),
    event("c", 3, { name: "forge.merge_request.ready", entity: about }),
    event("d", 4, { name: "other.thing", source: { owner: "other" } }),
  ]

  it("gives the newest first, how many pass, and every name kept", () => {
    const view = viewOf(events, { owner: "forge", limit: 2 })
    assert.deepStrictEqual(
      view.events.map((one) => one.id),
      ["c", "b"],
    )
    assert.strictEqual(view.total, 3)
    assert.deepStrictEqual(
      view.names.map((one) => [one.name, one.count]),
      [
        ["other.thing", 1],
        ["forge.merge_request.ready", 1],
        ["forge.merge_request.pipelineFailed", 2],
      ],
    )
  })

  it("narrows to what happened to one entity", () => {
    assert.deepStrictEqual(
      viewOf(events, { entity: about }).events.map((one) => one.id),
      ["c", "a"],
    )
    assert.deepStrictEqual(viewOf(events, { entity: { kind: "forge.issue", id: "7" } }).events, [])
  })
})
