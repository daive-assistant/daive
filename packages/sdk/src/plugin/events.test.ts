import { assert, describe, it } from "@effect/vitest"
import { literal } from "../contracts/index.ts"
import { customEvent, event, field, notice } from "./events.ts"
import { definePlugin } from "./handle.ts"
import { defineStore } from "./store.ts"

const label = literal("Label")

const Forge = definePlugin("forge", {
  store: defineStore({
    kinds: { merge_request: { id: "string", fields: {} } },
    sources: { mine: { label, kinds: ["merge_request"] } },
  }),
  events: {
    merge_request: {
      pipelineFailed: event({
        label,
        description: "Its pipeline failed.",
        fields: {
          pipeline: field.choice(["failed", "canceled"]),
          sha: field.optional(field.string()),
        },
        notice: { level: "error", label, help: label },
      }),
      pipelineFinished: event({ label, description: "Its pipeline finished.", version: 2 }),
    },
    reset: event({ label, description: "Everything was read again." }),
  },
  notices: { digest: notice({ level: "info", label, help: label, defaultOn: false }) },
})

describe("a plugin's events", () => {
  it("are declared as the core reads them: local names, their group as the row they are about", () => {
    assert.deepStrictEqual(Forge.declared.events, [
      {
        name: "merge_request.pipelineFailed",
        label,
        description: "Its pipeline failed.",
        fields: { pipeline: { choice: ["failed", "canceled"] }, sha: "string" },
        required: ["pipeline"],
        entity: "merge_request",
      },
      {
        name: "merge_request.pipelineFinished",
        label,
        description: "Its pipeline finished.",
        fields: {},
        entity: "merge_request",
        version: 2,
      },
      { name: "reset", label, description: "Everything was read again.", fields: {} },
    ])
  })

  it("are referred to by their whole names, with their row's kind and their notice", () => {
    const failed = Forge.events.merge_request.pipelineFailed
    assert.deepStrictEqual(failed, {
      _tag: "EventRef",
      plugin: "forge",
      name: "forge.merge_request.pipelineFailed",
      entity: "merge_request",
      notice: "pipelineFailed",
    })
    assert.strictEqual(Forge.events.merge_request.pipelineFinished.notice, undefined)
    assert.strictEqual(Forge.events.reset.entity, undefined)
    assert.strictEqual(Forge.events.merge_request.byName("pipelineFailed"), failed)
  })

  it("name a row of its store", () => {
    assert.deepStrictEqual(Forge.entityOf("merge_request", 42), {
      kind: "forge.merge_request",
      id: "42",
    })
  })
})

describe("a plugin's notices", () => {
  it("are those of its events, named as the event is in its group, then those told apart", () => {
    assert.deepStrictEqual(Forge.declared.notices, [
      { kind: "pipelineFailed", label, help: label, level: "error" },
      { kind: "digest", label, help: label, level: "info", defaultOn: false },
    ])
    assert.deepStrictEqual(Forge.notices.digest, {
      _tag: "NoticeRef",
      plugin: "forge",
      kind: "digest",
    })
  })
})

describe("a notice of two events of one name", () => {
  it("takes the name its event gives it", () => {
    const told = (kind?: string) => ({
      level: "info" as const,
      label,
      help: label,
      ...(kind === undefined ? {} : { kind }),
    })
    const Two = definePlugin("two", {
      events: {
        pull: { closed: event({ label, description: "Closed.", notice: told() }) },
        issue: { closed: event({ label, description: "Closed.", notice: told("issueClosed") }) },
      },
    })
    assert.deepStrictEqual(
      Two.declared.notices.map((one) => one.kind),
      ["closed", "issueClosed"],
    )
    assert.strictEqual(Two.events.issue.closed.notice, "issueClosed")
    assert.strictEqual(Two.events.issue.closed.name, "two.issue.closed")
  })
})

describe("a custom event", () => {
  it("is the person's, in the custom namespace", () => {
    assert.deepStrictEqual(customEvent("build.finished"), {
      _tag: "EventRef",
      plugin: "custom",
      name: "custom.build.finished",
      entity: undefined,
      notice: undefined,
    })
  })
})
