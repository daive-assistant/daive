import { describe, expect, it } from "vitest"
import type { EventKind } from "../contracts/index.ts"
import { eventFieldsOf, eventGroupsOf, eventSourceOf, eventTypeWordOf } from "./eventGroups.ts"

const kind = (name: string, more: Partial<EventKind> = {}): EventKind => ({
  name,
  owner: name.split(".")[0] ?? "",
  label: { literal: name },
  description: "",
  data: { record: {} },
  version: 1,
  ...more,
})

describe("eventSourceOf", () => {
  it("puts a kind with an entity in its entity's group, whoever declares it", () => {
    expect(
      eventSourceOf(kind("gitlab.merge_request.toReview", { entity: "gitlab.merge_request" })),
    ).toEqual({ _tag: "Target", kind: "gitlab.merge_request" })
  })

  it("splits the core's kinds into runs, sessions and the rest of Daive", () => {
    expect(eventSourceOf(kind("core.run.failed"))).toEqual({ _tag: "Runs" })
    expect(eventSourceOf(kind("core.session.waiting"))).toEqual({ _tag: "Sessions" })
    expect(eventSourceOf(kind("core.automation.paused"))).toEqual({ _tag: "Daive" })
  })

  it("keeps my own events together, and a plugin's without entity under the plugin", () => {
    expect(eventSourceOf(kind("custom.deploy.done"))).toEqual({ _tag: "Custom" })
    expect(eventSourceOf(kind("loops.loop.started"))).toEqual({ _tag: "Plugin", plugin: "loops" })
  })

  it("keeps a kind I declared with my events even when it happens to a kind of target", () => {
    expect(
      eventSourceOf(kind("custom.mergeRequestShipped", { entity: "gitlab.merge_request" })),
    ).toEqual({ _tag: "Custom" })
  })
})

describe("eventGroupsOf", () => {
  it("orders the groups mine, targets, plugins, runs, sessions, Daive", () => {
    const groups = eventGroupsOf([
      kind("custom.deploy.done"),
      kind("core.session.waiting"),
      kind("core.run.failed"),
      kind("loops.loop.started"),
      kind("gitlab.pipeline.failed", { entity: "gitlab.pipeline" }),
      kind("core.automation.paused"),
      kind("gitlab.merge_request.toReview", { entity: "gitlab.merge_request" }),
      kind("core.run.succeeded"),
    ])
    expect(groups.map((group) => group.id)).toEqual([
      "custom",
      "target:gitlab.pipeline",
      "target:gitlab.merge_request",
      "plugin:loops",
      "runs",
      "sessions",
      "daive",
    ])
    expect(groups.find((group) => group.id === "runs")?.kinds.map((one) => one.name)).toEqual([
      "core.run.failed",
      "core.run.succeeded",
    ])
  })

  it("gives no group for no kind", () => {
    expect(eventGroupsOf([])).toEqual([])
  })
})

describe("eventTypeWordOf", () => {
  it("says every text type text, and each other type its own word", () => {
    expect(eventTypeWordOf("string")).toBe("text")
    expect(eventTypeWordOf("markdown")).toBe("text")
    expect(eventTypeWordOf("branch")).toBe("text")
    expect(eventTypeWordOf("number")).toBe("number")
    expect(eventTypeWordOf("boolean")).toBe("boolean")
    expect(eventTypeWordOf("date")).toBe("date")
    expect(eventTypeWordOf("file")).toBe("file")
    expect(eventTypeWordOf({ choice: ["a", "b"] })).toBe("choice")
    expect(eventTypeWordOf({ target: "gitlab.merge_request" })).toBe("target")
    expect(eventTypeWordOf({ list: "string" })).toBe("list")
  })
})

describe("eventFieldsOf", () => {
  it("lists a kind's fields in its order, with their words", () => {
    const merged = kind("gitlab.merge_request.merged", {
      data: { record: { targetBranch: "branch", draft: "boolean", labels: { list: "string" } } },
    })
    expect(eventFieldsOf(merged)).toEqual([
      { name: "targetBranch", type: "text" },
      { name: "draft", type: "boolean" },
      { name: "labels", type: "list" },
    ])
  })
})
