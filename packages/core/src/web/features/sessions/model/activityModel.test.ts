import {
  PermissionAsked,
  type Receipt,
  SessionNotice,
  SessionsMessages,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
  type WorkspaceGit,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  changesCountOf,
  compactionOf,
  contextFillOf,
  editedFilesOf,
  usageOf,
} from "./activityModel.ts"
import { itemsOf, runningCallOf } from "./conversationModel.ts"
import { entries, request } from "./testing.ts"

const call = (id: string, tool: string) => new ToolUse({ id, tool, input: {} })

describe("runningCallOf", () => {
  it("says the last call still without a result, not one that waits for my yes", () => {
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
    // The call that waits for my yes does not run yet: what runs is the last one without a result.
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
        prepared: null,
        answering: [],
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

const receipt = (files: Receipt["files"], filesMore = 0): Receipt => ({
  files,
  filesMore,
  commands: [],
  commandsMore: 0,
  ran: 0,
  failed: 0,
  signal: "quiet",
  check: null,
  weakerSince: false,
  editedAfter: [],
  editedAfterCount: 0,
  subagentAfter: false,
  costUsd: null,
  durationMs: null,
})

const file = (path: string, edits: number, seq: number) => ({
  path,
  outside: false,
  inert: false,
  edits,
  seq,
  at: null,
})

describe("editedFilesOf", () => {
  it("adds up a file's edits over the turns, the most recently edited first", () => {
    const edited = editedFilesOf([
      receipt([file("src/webhooks.ts", 2, 4), file("README.md", 1, 3)]),
      receipt([file("src/webhooks.ts", 1, 9)], 2),
    ])
    assert.deepStrictEqual(edited, {
      files: [
        { path: "src/webhooks.ts", edits: 3, seq: 9, outside: false },
        { path: "README.md", edits: 1, seq: 3, outside: false },
      ],
      more: 2,
    })
    assert.deepStrictEqual(editedFilesOf([]), { files: [], more: 0 })
  })
})

describe("compactionOf", () => {
  it("gives the last notice that Claude Code made room, as it was told", () => {
    const made = SessionsMessages.text("compacted", { before: 168_000, after: 41_000 })
    const items = itemsOf(
      entries(
        new UserMessage({ text: "go" }),
        new SessionNotice({ level: "info", text: SessionsMessages.text("compactedPlain") }),
        new SessionNotice({ level: "info", text: made }),
        new SessionNotice({ level: "info", text: { literal: "A task ended." } }),
      ),
    )
    assert.deepStrictEqual(compactionOf(items), made)
    assert.isNull(compactionOf(itemsOf(entries(new UserMessage({ text: "go" })))))
  })
})
