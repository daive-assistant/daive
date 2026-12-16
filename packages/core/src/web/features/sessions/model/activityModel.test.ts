import {
  PermissionAsked,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
  type WorkspaceGit,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  changesCountOf,
  contextFillOf,
  subagentsOf,
  toolsUsedOf,
  usageOf,
} from "./activityModel.ts"
import { itemsOf, runningCallOf } from "./conversationModel.ts"
import { entries, request } from "./testing.ts"

const call = (id: string, tool: string) => new ToolUse({ id, tool, input: {} })

describe("toolsUsedOf", () => {
  it("counts each tool, the most called first, then in the order they came", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "go" }),
        call("1", "Read"),
        call("2", "Bash"),
        call("3", "Grep"),
        call("4", "Bash"),
      ),
    )
    assert.deepStrictEqual(toolsUsedOf(items), [
      { tool: "Bash", count: 2 },
      { tool: "Read", count: 1 },
      { tool: "Grep", count: 1 },
    ])
    assert.deepStrictEqual(toolsUsedOf([]), [])
  })

  it("leaves out a call waiting for my yes, and the subagents, said apart", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "go" }),
        call("1", "Read"),
        new ToolUse({ id: "2", tool: "Task", input: { description: "Find the webhooks" } }),
        new ToolResult({ id: "2", isError: false, text: "Found" }),
        call("q", "AskUserQuestion"),
        new ToolResult({ id: "q", isError: false, text: "main" }),
        call("p", "Bash"),
        new PermissionAsked({ request: request("p") }),
      ),
    )
    assert.deepStrictEqual(toolsUsedOf(items), [{ tool: "Read", count: 1 }])
    assert.deepStrictEqual(subagentsOf(items), [
      { seq: 3, description: "Find the webhooks", state: "done" },
    ])
    // It does not run yet either: what runs is the last call still without a result.
    assert.strictEqual(runningCallOf(items, true)?.use.id, "1")
  })
})

describe("usageOf", () => {
  it("sums what the answers took and counts them", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "a" }),
        new TurnFinished({ error: null, costUsd: 0.1, durationMs: 1500 }),
        new UserMessage({ text: "b" }),
        new TurnFinished({ error: null, costUsd: null, durationMs: null }),
        new UserMessage({ text: "c" }),
        new TurnFinished({ error: null, costUsd: 0.1, durationMs: 500 }),
      ),
    )
    assert.deepStrictEqual(usageOf(items), { answerMs: 2000, answers: 3 })
    assert.deepStrictEqual(usageOf([]), { answerMs: null, answers: 0 })
  })

  it("counts the turn under way as the 'Turns' menu does", () => {
    const items = itemsOf(entries(new UserMessage({ text: "a" })))
    assert.deepStrictEqual(usageOf(items), { answerMs: null, answers: 1 })
  })
})

describe("changesCountOf", () => {
  const git: WorkspaceGit = {
    workspace: "api",
    status: {
      branch: "main",
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [
        { path: "a.ts", code: " M" },
        { path: "b.ts", code: "??" },
      ],
      truncated: false,
    },
    worktrees: [
      {
        workspace: "api",
        path: "/work/api/.claude/worktrees/fix",
        branch: "fix",
        owned: true,
        locked: null,
        prunable: false,
        ahead: 1,
        behind: 0,
        dirty: 3,
      },
    ],
    readAt: 0,
    failure: null,
  }

  it("counts the files changed in the worktree, else in the main checkout", () => {
    const worktree = { path: "/work/api/.claude/worktrees/fix" }
    assert.strictEqual(changesCountOf({ cwd: worktree.path, worktree }, git), 3)
    assert.strictEqual(changesCountOf({ cwd: "/work/api", worktree: null }, git), 2)
  })

  it("tells nothing when git did not", () => {
    assert.isNull(changesCountOf({ cwd: "/work/api", worktree: null }, null))
    assert.isNull(changesCountOf({ cwd: "/work/api", worktree: null }, { ...git, status: null }))
    assert.isNull(changesCountOf({ cwd: "/x", worktree: { path: "/elsewhere" } }, git))
  })
})

describe("contextFillOf", () => {
  const context = {
    model: "claude-opus-5-5",
    inputTokens: 6,
    cacheCreationTokens: 1_994,
    cacheReadTokens: 48_000,
    outputTokens: 900,
    windowTokens: 200_000,
  }

  it("counts what the last call was sent, its output aside, against the window", () => {
    assert.deepStrictEqual(contextFillOf(context), { used: 50_000, window: 200_000, share: 0.25 })
  })

  it("has no share while the window is not told", () => {
    assert.deepStrictEqual(contextFillOf({ ...context, windowTokens: null }), {
      used: 50_000,
      window: null,
      share: null,
    })
  })
})
