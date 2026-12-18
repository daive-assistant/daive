import { commandMessageOf, ToolResult } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  daiveToolLabelOf,
  editOf,
  exitCodeOf,
  isFailedResult,
  languageOf,
  lookOf,
  planOf,
  relativePath,
  todosOf,
} from "./toolLooks.ts"

const CWD = "/work/api"

describe("lookOf", () => {
  it("reads a command, and its exit code once it failed", () => {
    const failed = new ToolResult({ id: "a", isError: true, text: "Error: Exit code 2\nFAIL" })
    assert.deepStrictEqual(lookOf("Bash", { command: "npm test\n--watch" }, failed, CWD), {
      kind: "shell",
      verb: "verbShell",
      subject: "npm test",
      badge: { kind: "exit", code: 2 },
    })
    assert.isNull(lookOf("Bash", { command: "ls" }, null, CWD).badge)
  })

  it("names a file from the workspace's folder", () => {
    assert.strictEqual(
      lookOf("Edit", { file_path: "/work/api/src/a.ts" }, null, CWD).subject,
      "src/a.ts",
    )
    assert.strictEqual(lookOf("Read", { file_path: "/etc/hosts" }, null, CWD).subject, "/etc/hosts")
    assert.strictEqual(
      lookOf("Read", { file_path: "/work/api/a.ts", offset: 10, limit: 20 }, null, CWD).subject,
      "a.ts:10–30",
    )
  })

  it("counts the lines written and the results found", () => {
    assert.deepStrictEqual(
      lookOf("Write", { file_path: "/work/api/a", content: "1\n2\n3" }, null, CWD).badge,
      {
        kind: "lines",
        count: 3,
      },
    )
    const found = new ToolResult({ id: "g", isError: false, text: "a.ts\nb.ts\n" })
    const grep = lookOf("Grep", { pattern: "TODO", path: "/work/api/src" }, found, CWD)
    assert.strictEqual(grep.subject, "TODO · src")
    assert.deepStrictEqual(grep.badge, { kind: "results", count: 2 })
  })

  it("tells the todos done", () => {
    const todos = [
      { content: "Read", status: "completed", activeForm: "Reading" },
      { content: "Fix", status: "in_progress", activeForm: "Fixing" },
    ]
    assert.strictEqual(lookOf("TodoWrite", { todos }, null, CWD).subject, todos[1]?.content)
    assert.deepStrictEqual(lookOf("TodoWrite", { todos }, null, CWD).badge, {
      kind: "todos",
      done: 1,
      total: 2,
    })
  })

  it("knows subagents, skills, MCP tools and the rest", () => {
    assert.strictEqual(lookOf("Task", { description: "Find callers" }, null, CWD).kind, "subagent")
    assert.strictEqual(lookOf("Skill", { skill: "review" }, null, CWD).subject, "/review")
    assert.strictEqual(
      lookOf("mcp__daive__gitlab_post_note", {}, null, CWD).subject,
      "daive › gitlab_post_note",
    )
    assert.deepStrictEqual(lookOf("Frobnicate", {}, null, CWD), {
      kind: "other",
      verb: "verbOther",
      subject: "Frobnicate",
      badge: null,
    })
  })
})

describe("the helpers of the cards", () => {
  it("reads an exit code only from a failure", () => {
    assert.isNull(exitCodeOf(null))
    assert.isNull(exitCodeOf(new ToolResult({ id: "a", isError: false, text: "exit code 3" })))
    assert.isNull(
      exitCodeOf(
        new ToolResult({ id: "a", isError: true, text: "The user doesn't want to proceed" }),
      ),
    )
  })

  it("keeps a path outside the folder as written", () => {
    assert.strictEqual(relativePath("/work/api/a.ts", "/work/api/"), "a.ts")
    assert.strictEqual(relativePath("/work/apix/a.ts", "/work/api"), "/work/apix/a.ts")
  })

  it("reads the edits of Edit and MultiEdit", () => {
    assert.deepStrictEqual(editOf({ old_string: "a", new_string: "b" }), [
      { before: "a", after: "b" },
    ])
    assert.deepStrictEqual(
      editOf({
        edits: [
          { old_string: "a", new_string: "b" },
          { old_string: "c", new_string: "d" },
        ],
      }),
      [
        { before: "a", after: "b" },
        { before: "c", after: "d" },
      ],
    )
  })

  it("guesses the language of a file", () => {
    assert.strictEqual(languageOf("src/a.tsx"), "typescript")
    assert.isUndefined(languageOf("README"))
  })

  it("drops a todo it cannot read", () => {
    assert.deepStrictEqual(
      todosOf({
        todos: [
          { content: "x", status: "later" },
          { content: "y", status: "pending" },
        ],
      }),
      [{ content: "y", status: "pending", activeForm: "y" }],
    )
  })
})

describe("planOf", () => {
  const write = (...statuses: ReadonlyArray<string>) => ({
    tool: "TodoWrite",
    input: { todos: statuses.map((status, index) => ({ content: `step ${index + 1}`, status })) },
  })

  it("follows the last TodoWrite, on its step under way", () => {
    const plan = planOf([
      write("pending", "pending"),
      { tool: "Read", input: {} },
      write("completed", "in_progress", "pending"),
    ])
    assert.strictEqual(plan?.done, 1)
    assert.strictEqual(plan?.todos.length, 3)
    assert.strictEqual(plan?.current?.content, "step 2")
  })

  it("goes away once every step is done, or with no plan", () => {
    assert.isNull(planOf([write("completed", "completed")]))
    assert.isNull(planOf([{ tool: "Read", input: {} }]))
  })
})

describe("a plan all done", () => {
  it("says it is done rather than 'Plans' with nothing after it", () => {
    const todos = [
      { content: "one", activeForm: "Doing one", status: "completed" },
      { content: "two", activeForm: "Doing two", status: "completed" },
    ]
    const look = lookOf("TodoWrite", { todos }, null, "/code")
    assert.strictEqual(look.verb, "verbTodosDone")
    assert.strictEqual(look.subject, "")
    assert.deepStrictEqual(look.badge, { kind: "todos", done: 2, total: 2 })
  })
})

describe("a command I ran instead of Claude", () => {
  const refusal = (code: number) =>
    new ToolResult({
      id: "a",
      isError: true,
      text: `The user doesn't want to proceed with this tool use. Reason: I ran it.\n${commandMessageOf(
        { command: "npm test", stdout: "ok\n", stderr: "", end: { _tag: "Exited", code } },
      )}`,
    })

  it("says so on the call's line, with how it ended", () => {
    assert.deepStrictEqual(lookOf("Bash", { command: "npm test" }, refusal(0), CWD).badge, {
      kind: "mine",
      end: { _tag: "Exited", code: 0 },
    })
  })

  it("fails only when the command failed", () => {
    assert.isFalse(isFailedResult(refusal(0)))
    assert.isTrue(isFailedResult(refusal(2)))
    assert.isTrue(isFailedResult(new ToolResult({ id: "b", isError: true, text: "denied" })))
    assert.isFalse(isFailedResult(new ToolResult({ id: "c", isError: false, text: "ok" })))
  })
})

describe("planOf with TaskCreate and TaskUpdate", () => {
  const create = (subject: string, id?: string) => ({
    tool: "TaskCreate",
    input: { subject, description: subject },
    result:
      id === undefined
        ? null
        : new ToolResult({
            id: `c-${subject}`,
            isError: false,
            text: `Task #${id} created successfully: ${subject}`,
          }),
  })
  const update = (taskId: string, fields: Readonly<Record<string, unknown>>) => ({
    tool: "TaskUpdate",
    input: { taskId, ...fields },
    result: null,
  })

  it("folds the tasks created and their updates into a plan", () => {
    const plan = planOf([
      create("Read the senders", "1"),
      create("Sign the body", "2"),
      create("Run the tests", "3"),
      update("1", { status: "completed" }),
      update("2", { status: "in_progress" }),
    ])
    assert.strictEqual(plan?.todos.length, 3)
    assert.strictEqual(plan?.done, 1)
    assert.strictEqual(plan?.current?.content, "Sign the body")
  })

  it("follows the order of creation when no number can be read", () => {
    const plan = planOf([
      create("One"),
      create("Two"),
      update("2", { status: "completed" }),
      update("1", { status: "in_progress", activeForm: "Doing one" }),
    ])
    assert.strictEqual(plan?.done, 1)
    assert.strictEqual(plan?.current?.content, "One")
    assert.strictEqual(plan?.current?.activeForm, "Doing one")
  })

  it("drops a deleted task, and goes away once every task left is done", () => {
    assert.isNull(
      planOf([
        create("One", "1"),
        create("Two", "2"),
        update("2", { status: "deleted" }),
        update("1", { status: "completed" }),
      ]),
    )
  })

  it("shows no plan it cannot trust: an update of a task it never saw", () => {
    assert.isNull(planOf([create("One", "1"), update("7", { status: "completed" })]))
  })

  it("leaves out a task that failed to be created, and an update that failed", () => {
    const failed = new ToolResult({ id: "x", isError: true, text: "no" })
    const plan = planOf([
      { ...create("Never made"), result: failed },
      create("One", "1"),
      { ...update("1", { status: "completed" }), result: failed },
    ])
    assert.strictEqual(plan?.todos.length, 1)
    assert.strictEqual(plan?.done, 0)
  })

  it("lets a TodoWrite start the plan again", () => {
    const plan = planOf([
      create("Old", "1"),
      {
        tool: "TodoWrite",
        input: { todos: [{ content: "New", status: "pending", activeForm: "New" }] },
      },
    ])
    assert.deepStrictEqual(
      plan?.todos.map((todo) => todo.content),
      ["New"],
    )
  })
})

describe("daiveToolLabelOf", () => {
  const catalog = {
    tools: [{ name: "scripts_list_scripts", label: { literal: "Reads my scripts" } }],
    operations: [{ id: "gitlab.post_review", label: { literal: "Posts a review" } }],
  }

  it("reads a plugin's session tool by the words it gave", () => {
    assert.deepStrictEqual(daiveToolLabelOf("mcp__daive__scripts_list_scripts", catalog), {
      literal: "Reads my scripts",
    })
  })

  it("reads the tool an operation derives into by the operation's label", () => {
    assert.deepStrictEqual(daiveToolLabelOf("mcp__daive__gitlab_post_review", catalog), {
      literal: "Posts a review",
    })
  })

  it("has no words for a tool the catalog does not know, or one that is not Daive's", () => {
    assert.isNull(daiveToolLabelOf("mcp__daive__notes_list", catalog))
    assert.isNull(daiveToolLabelOf("mcp__other__scripts_list_scripts", catalog))
    assert.isNull(daiveToolLabelOf("Read", catalog))
    assert.isNull(daiveToolLabelOf("mcp__daive__notes_list", null))
  })
})
