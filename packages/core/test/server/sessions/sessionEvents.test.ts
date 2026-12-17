import {
  AssistantText,
  CORE_EVENT_KINDS,
  type EventData,
  PermissionAnswered,
  type PermissionRequest,
  type Session,
  type SessionEvent,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { dataIssue } from "../../../src/server/events/domain/events.ts"
import {
  sessionEventOf,
  sessionStatusEventsOf,
} from "../../../src/server/sessions/domain/sessionEvents.ts"

/** Every event recorded follows the core's kind of its name. */
const assertDeclared = (events: ReadonlyArray<{ name: string; data: EventData }>) => {
  for (const event of events) {
    const kind = CORE_EVENT_KINDS.find((one) => one.name === event.name)
    assert.isDefined(kind, event.name)
    if (kind !== undefined) assert.isNull(dataIssue(kind, event.data), event.name)
  }
}

const names = (events: ReadonlyArray<{ name: string }>) => events.map((one) => one.name)

/** A request of Claude, as the conversation holds it: only what an event reads of it. */
const request = (tool: string, input: unknown) =>
  ({ id: "call-1", tool, input }) as unknown as PermissionRequest

const asked = (tool: string, input: unknown) =>
  ({ _tag: "PermissionAsked", request: request(tool, input) }) as unknown as SessionEvent

describe("what a session's conversation records", () => {
  const of = (event: SessionEvent, tools: Record<string, string> = {}) =>
    sessionEventOf("s-1", event, (id) => tools[id])

  it("records what is sent, the calls and their answers, the requests and the end of an answer", () => {
    const recorded = [
      of(new UserMessage({ text: "Fix the pipeline" })),
      of(new ToolUse({ id: "call-1", tool: "Bash", input: { command: "pnpm test" } })),
      of(new ToolResult({ id: "call-1", isError: false, text: "ok" }), { "call-1": "Bash" }),
      of(asked("Bash", { command: "rm -rf dist" })),
      of(asked("AskUserQuestion", { questions: [{ question: "Which?" }, { question: "Why?" }] })),
      of(asked("ExitPlanMode", { plan: "# Plan" })),
      of(new PermissionAnswered({ requestId: "call-1", allowed: true })),
      of(new TurnFinished({ error: null, costUsd: 0.12, durationMs: 900 })),
    ].flatMap((one) => (one === null ? [] : [one]))
    assert.deepStrictEqual(names(recorded), [
      "core.session.prompted",
      "core.session.toolUsed",
      "core.session.toolAnswered",
      "core.session.permissionAsked",
      "core.session.askUserQuestion",
      "core.session.planProposed",
      "core.session.permissionAnswered",
      "core.session.turnFinished",
    ])
    assert.strictEqual(recorded[0]?.data.length, "Fix the pipeline".length)
    assert.deepStrictEqual(recorded[1]?.data, { session: "s-1", toolUse: "call-1", tool: "Bash" })
    assert.strictEqual(recorded[2]?.data.tool, "Bash")
    assert.strictEqual(recorded[4]?.data.questions, 2)
    assert.deepStrictEqual(recorded[5]?.data, { session: "s-1", request: "call-1" })
    assert.strictEqual(recorded[7]?.data.costUsd, 0.12)
    assert.isUndefined(recorded[7]?.data.failed)
    assert.isTrue(recorded.every((one) => one.data.session === "s-1"))
    assertDeclared(recorded)
  })

  it("records nothing of Claude's own words", () => {
    assert.isNull(of(new AssistantText({ text: "Looking at it" })))
  })

  it("says an answer I stopped, or that a limit stopped", () => {
    const stopped = of(
      new TurnFinished({ error: null, costUsd: null, durationMs: null, stopped: true }),
    )
    assert.deepStrictEqual(stopped?.data, { session: "s-1", stopped: true })
    const limited = of(new TurnFinished({ error: null, costUsd: 1, durationMs: 5, limit: "turns" }))
    assert.strictEqual(limited?.data.limit, "turns")
    assertDeclared([stopped, limited].flatMap((one) => (one === null ? [] : [one])))
  })

  it("keeps references only: no text sent, called, answered, asked, planned or decided", () => {
    // The events are on disk for 30 days: Daive stores no copy of a conversation there.
    const said = "ada.lovelace@example.com"
    const recorded = [
      of(new UserMessage({ text: `Write to ${said}` })),
      of(new ToolUse({ id: "call-1", tool: "Bash", input: { command: `mail ${said}` } })),
      of(new ToolResult({ id: "call-1", isError: true, text: `no route to ${said}` })),
      of(asked("Bash", { command: `mail ${said}` })),
      of(asked("AskUserQuestion", { questions: [{ question: `Is ${said} right?` }] })),
      of(asked("ExitPlanMode", { plan: `1. Write to ${said}` })),
      of(
        new PermissionAnswered({
          requestId: "call-1",
          allowed: true,
          decision: { answers: { q: said } },
        } as never),
      ),
      of(new TurnFinished({ error: `failed on ${said}`, costUsd: null, durationMs: null })),
    ].flatMap((one) => (one === null ? [] : [one]))
    assert.lengthOf(recorded, 8)
    assert.notInclude(JSON.stringify(recorded), said)
    assert.notInclude(JSON.stringify(recorded), "lovelace")
    assert.isTrue(recorded[7]?.data.failed)
    // Each of them declares no field that could hold a text.
    for (const kind of CORE_EVENT_KINDS.filter((one) => one.name.startsWith("core.session."))) {
      for (const [field, type] of Object.entries(kind.data.record)) {
        assert.isFalse(type === "text" || type === "markdown", `${kind.name}.${field}`)
      }
    }
    assertDeclared(recorded)
  })
})

describe("what a session's status records", () => {
  const sessionOf = (status: Session["status"], pending = 0) =>
    ({
      id: "s-1",
      status,
      pending: Array.from({ length: pending }, () => request("Bash", {})),
      readOutside: false,
    }) as unknown as Session

  it("opens, waits with its requests, fails, is interrupted and closes", () => {
    const recorded = [
      ...sessionStatusEventsOf(undefined, sessionOf("idle")),
      ...sessionStatusEventsOf(sessionOf("running"), sessionOf("waiting", 2)),
      ...sessionStatusEventsOf(sessionOf("running"), sessionOf("failed")),
      ...sessionStatusEventsOf(sessionOf("running"), sessionOf("interrupted")),
      ...sessionStatusEventsOf(sessionOf("idle"), undefined),
    ]
    assert.deepStrictEqual(names(recorded), [
      "core.session.started",
      "core.session.waiting",
      "core.session.failed",
      "core.session.interrupted",
      "core.session.closed",
    ])
    assert.strictEqual(recorded[1]?.data.requests, 2)
    assertDeclared(recorded)
  })

  it("records nothing when its status stays, nor of nothing at all", () => {
    assert.deepStrictEqual(sessionStatusEventsOf(sessionOf("running"), sessionOf("running")), [])
    assert.deepStrictEqual(sessionStatusEventsOf(sessionOf("idle"), sessionOf("running")), [])
    assert.deepStrictEqual(sessionStatusEventsOf(undefined, undefined), [])
  })
})
