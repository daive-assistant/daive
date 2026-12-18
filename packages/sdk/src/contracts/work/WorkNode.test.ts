import { assert, describe, it } from "@effect/vitest"
import { copyIssues } from "../../i18n/index.ts"
import { WorkMessages } from "./messages.ts"
import { commandWorkId, liveTasksOf, taskWorkId, workRefOf, workUnder } from "./WorkNode.ts"

describe("workRefOf", () => {
  it("reads each shape of id, and nothing else", () => {
    assert.deepStrictEqual(workRefOf("run:r1"), { _tag: "Run", id: "r1" })
    assert.deepStrictEqual(workRefOf("session:s1"), { _tag: "Session", id: "s1" })
    assert.deepStrictEqual(workRefOf(taskWorkId("s1", "t1")), {
      _tag: "Task",
      session: "s1",
      task: "t1",
    })
    assert.deepStrictEqual(workRefOf(commandWorkId("s1")), { _tag: "Command", session: "s1" })
    assert.deepStrictEqual(workRefOf("step:x"), { _tag: "Step", id: "x" })
    for (const id of [
      "",
      "run:",
      "nonsense",
      "task:s1",
      "task:/t1",
      "task:s1/",
      "session:a/b",
      "other:x",
    ])
      assert.isNull(workRefOf(id), id)
  })
})

describe("workUnder and liveTasksOf", () => {
  const nodes = new Map(
    [
      { id: "run:r", parent: null, state: "working" as const },
      { id: "session:s", parent: "run:r", state: "working" as const },
      { id: "task:s/a", parent: "session:s", state: "working" as const },
      { id: "task:s/b", parent: "task:s/a", state: "done" as const },
      { id: "task:s/command", parent: "session:s", state: "working" as const },
      { id: "session:other", parent: null, state: "working" as const },
    ].map((node) => [node.id, node] as const),
  )

  it("finds a node and all under it, none for one not there", () => {
    assert.sameMembers(
      [...workUnder(nodes, "session:s")],
      ["session:s", "task:s/a", "task:s/b", "task:s/command"],
    )
    assert.strictEqual(workUnder(nodes, "run:none").size, 0)
  })

  it("counts the tasks that live, my command left out", () => {
    assert.strictEqual(liveTasksOf(nodes.values()), 1)
  })
})

describe("WorkMessages", () => {
  it("follows the copy rules with the words of the tree", () => {
    assert.deepStrictEqual(copyIssues(WorkMessages), [])
  })
})
