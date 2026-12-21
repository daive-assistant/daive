import {
  AssistantText,
  GLIMPSE_LINE_LIMIT,
  GLIMPSE_LINES,
  GLIMPSE_TARGET_LIMIT,
  type GlimpseRow,
  PermissionAsked,
  PermissionRequest,
  SessionEntry,
  type SessionEvent,
  ToolResult,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { foldGlimpse } from "../../../../src/server/sessions/domain/glimpse.ts"

const entry = (seq: number, event: SessionEvent) => new SessionEntry({ seq, at: seq * 1000, event })

const foldAll = (events: ReadonlyArray<SessionEvent>, scrub?: (text: string) => string) =>
  events.reduce<ReadonlyArray<GlimpseRow>>(
    (lines, event, index) => foldGlimpse(lines, entry(index + 1, event), scrub),
    [],
  )

const request = (fields: Partial<ConstructorParameters<typeof PermissionRequest>[0]>) =>
  new PermissionRequest({
    id: "r1",
    tool: "Bash",
    input: { command: "pnpm test --filter api" },
    title: null,
    reason: null,
    preview: null,
    ...fields,
  })

describe("foldGlimpse", () => {
  it("adds a line for Claude's words, a tool call and a request, at their place", () => {
    const lines = foldAll([
      new UserMessage({ text: "fix it" }),
      new AssistantText({ text: "I look at\n\nthe tests." }),
      new ToolUse({ id: "t1", tool: "Bash", input: { command: "npm test\nnpm run lint" } }),
      new ToolResult({ id: "t1", isError: false, text: "ok" }),
      new ToolUse({ id: "t2", tool: "TodoWrite", input: { todos: [] } }),
      new PermissionAsked({ request: request({}) }),
    ])
    expect(lines).toEqual([
      { seq: 2, at: 2000, line: { _tag: "Said", text: "I look at the tests." } },
      { seq: 3, at: 3000, line: { _tag: "Called", tool: "Bash", target: "npm test" } },
      { seq: 5, at: 5000, line: { _tag: "Called", tool: "TodoWrite", target: "" } },
      { seq: 6, at: 6000, line: { _tag: "Asked", text: "Bash pnpm test --filter api" } },
    ])
  })

  it("asks in Claude Code's sentence, or the question, when there is one", () => {
    const [titled, question] = foldAll([
      new PermissionAsked({ request: request({ title: "Run the tests of api" }) }),
      new PermissionAsked({
        request: request({
          tool: "AskUserQuestion",
          input: { questions: [{ question: "Which branch?", options: [] }] },
        }),
      }),
    ])
    expect(titled?.line).toEqual({ _tag: "Asked", text: "Run the tests of api" })
    expect(question?.line).toEqual({ _tag: "Asked", text: "Which branch?" })
  })

  it("keeps the last eight lines, the oldest first", () => {
    const lines = foldAll(
      Array.from({ length: 12 }, (_, index) => new AssistantText({ text: `line ${index + 1}` })),
    )
    expect(lines).toHaveLength(GLIMPSE_LINES)
    expect(lines.map((row) => row.seq)).toEqual([5, 6, 7, 8, 9, 10, 11, 12])
  })

  it("cuts a line and a target to their limits", () => {
    const [said, called] = foldAll([
      new AssistantText({ text: "word ".repeat(100) }),
      new ToolUse({ id: "t1", tool: "Read", input: { file_path: `src/${"a".repeat(200)}.ts` } }),
    ])
    expect(said?.line._tag === "Said" && [...said.line.text].length).toBe(GLIMPSE_LINE_LIMIT)
    expect(called?.line._tag === "Called" && [...called.line.target].length).toBe(
      GLIMPSE_TARGET_LIMIT,
    )
  })

  it("scrubs a secret before it is cut", () => {
    const secret = "s3cret-value-abcdef"
    const scrub = (text: string) => text.split(secret).join("•••")
    const lines = foldAll(
      [
        new AssistantText({ text: `The token is ${secret}` }),
        new ToolUse({ id: "t1", tool: "Bash", input: { command: `curl -H ${secret} x` } }),
        new PermissionAsked({ request: request({ title: `Send ${secret}?` }) }),
      ],
      scrub,
    )
    expect(JSON.stringify(lines)).not.toContain(secret)
    expect(lines.map((row) => row.line)).toEqual([
      { _tag: "Said", text: "The token is •••" },
      { _tag: "Called", tool: "Bash", target: "curl -H ••• x" },
      { _tag: "Asked", text: "Send •••?" },
    ])
  })

  it("leaves the lines as they were for an entry it adds nothing for, or one already folded", () => {
    const lines = foldAll([new AssistantText({ text: "done" })])
    expect(foldGlimpse(lines, entry(2, new UserMessage({ text: "next" })))).toBe(lines)
    expect(foldGlimpse(lines, entry(2, new AssistantText({ text: "  " })))).toBe(lines)
    expect(foldGlimpse(lines, entry(1, new AssistantText({ text: "again" })))).toBe(lines)
  })
})
