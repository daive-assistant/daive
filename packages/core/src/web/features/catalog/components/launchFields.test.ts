import {
  type Launchable,
  type LaunchPlan,
  literal,
  type PlannedInput,
  type TargetSnapshot,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { CatalogWebMessages } from "../messages.ts"
import { fieldsOf } from "./launchFields.ts"

const text = CatalogWebMessages.text

const target: TargetSnapshot = {
  ref: { kind: "forge.merge_request", id: "42" },
  label: "team/api!42",
  title: "Fix login",
  url: null,
  href: null,
  stages: [],
  name: "fix-login",
  branch: "fix-login",
  values: {},
  workspace: { _tag: "Found", workspace: "api" },
  readAt: 0,
}

const launchable: Launchable = {
  subject: { kind: "helper", name: "review" },
  digest: "d",
  label: literal("Review"),
  description: literal(""),
  inputs: [
    { name: "mr", type: { target: "forge.merge_request" }, label: literal("Merge request") },
    { name: "branch", type: "branch", label: literal("Branch") },
    { name: "note", type: "text", label: literal("Note"), required: false },
    { name: "size", type: { choice: ["s", "l"] }, label: literal("Size") },
    { name: "threads", type: { list: "string" }, label: literal("Threads") },
    { name: "tags", type: { list: "branch" }, label: literal("Tags"), required: false },
    { name: "attachment", type: "file", label: literal("File") },
    { name: "found", type: { record: { file: "path" } }, label: literal("Found") },
    { name: "deep", type: "boolean", label: literal("Deep"), required: false },
  ],
  outputs: [],
  bindings: [
    {
      kind: "forge.merge_request",
      inputs: {
        mr: { from: "target" },
        branch: { from: "target", field: "branch" },
        threads: { from: "target", field: "threads", pick: true },
      },
    },
  ],
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
}

const input = (
  name: string,
  value: PlannedInput["value"],
  source: PlannedInput["source"],
  state: PlannedInput["state"],
  note: PlannedInput["note"] = null,
): PlannedInput => ({ name, value, source, state, trust: "own", note })

const plan: LaunchPlan = {
  role: "target",
  inputs: [
    input("mr", { kind: "forge.merge_request", id: "42", label: "team/api!42" }, "target", "ready"),
    input("branch", "fix-login", "target", "ready"),
    input("note", null, "none", "empty"),
    input("size", null, "none", "missing"),
    input("threads", [], "target", "reading"),
    input("tags", [], "none", "empty", literal("could not read")),
    input("deep", false, "default", "ready"),
  ],
  placement: null,
  needs: [],
  reads: [],
  readsOutside: false,
  seen: null,
  request: null,
}

describe("fieldsOf", () => {
  const fields = fieldsOf(launchable, plan, [target], {}, (_kind, field) =>
    field === "branch" ? literal("Source branch") : null,
  )
  const byName = (name: string) => fields.find((one) => one.name === name)

  it("asks all but the target it runs on and a file", () => {
    expect(fields.map((one) => one.name)).toEqual([
      "branch",
      "note",
      "size",
      "threads",
      "tags",
      "found",
      "deep",
    ])
  })

  it("says where a prefilled value comes from, by the target's field label", () => {
    expect(byName("branch")).toMatchObject({
      kind: "branch",
      source: literal("Source branch"),
      group: text("group.fromTarget"),
      missing: false,
    })
    expect(byName("deep")).toMatchObject({ kind: "toggle", source: text("source.default") })
    expect(byName("note")).toMatchObject({ kind: "multiline", group: text("group.toFill") })
    expect(byName("note")).not.toHaveProperty("source")
  })

  it("marks a required field still empty, never one being read", () => {
    expect(byName("size")).toMatchObject({ kind: "select", missing: true, required: true })
    expect(byName("note")).toMatchObject({ missing: false, required: false })
    expect(byName("threads")).toMatchObject({ state: "reading", missing: false })
    expect(byName("tags")).toMatchObject({ kind: "list", item: "branch", state: "failed" })
  })

  it("offers a picked list once its read is done", () => {
    expect(byName("threads")).toMatchObject({ kind: "pick", options: [], many: true })
    const read = fieldsOf(launchable, plan, [target], {
      "f:forge.merge_request:42:threads": { _tag: "Done", value: ["t1", "t2"] },
    }).find((one) => one.name === "threads")
    expect(read).toMatchObject({
      kind: "pick",
      options: [
        { value: "t1", label: literal("t1") },
        { value: "t2", label: literal("t2") },
      ],
    })
  })
})
