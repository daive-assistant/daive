import { assert, describe, it } from "@effect/vitest"
import {
  eventsOf,
  settledOf,
  unreadOf,
} from "../../../src/server/sessions/adapters/sdkTranslation.ts"

/*
 * What the adapter reads of the tasks of a process, one case per line of the table of spec 04:
 * `eventsOf` stays pure and reads every field with care, never trusting the SDK's type.
 */

type SDKMessage = Parameters<typeof eventsOf>[0]
const sent = (message: object) => message as SDKMessage
const system = (subtype: string, fields: object) => sent({ type: "system", subtype, ...fields })

describe("eventsOf: the tasks", () => {
  it("reads a task that started, its housekeeping hidden", () => {
    assert.deepStrictEqual(
      eventsOf(
        system("task_started", {
          task_id: "a1",
          run_id: "r1",
          tool_use_id: "u1",
          description: "Review the error handling",
          subagent_type: "general-purpose",
          is_backgrounded: true,
          parent_task_id: "a0",
          task_type: "local_agent",
        }),
      ),
      [
        {
          _tag: "TaskStarted",
          task: "a1",
          run: "r1",
          toolUse: "u1",
          parent: "a0",
          type: "local_agent",
          agentType: "general-purpose",
          label: "Review the error handling",
          workflow: null,
          background: true,
          hidden: false,
        },
      ],
    )
    const [ambient] = eventsOf(
      system("task_started", { task_id: "w", description: "watch", ambient: true }),
    )
    const [skipped] = eventsOf(
      system("task_started", { task_id: "s", description: "skip", skip_transcript: true }),
    )
    assert.isTrue(ambient?._tag === "TaskStarted" && ambient.hidden)
    assert.isTrue(skipped?._tag === "TaskStarted" && skipped.hidden)
  })

  it("reads what a task did so far", () => {
    assert.deepStrictEqual(
      eventsOf(
        system("task_progress", {
          task_id: "a1",
          run_id: "r1",
          description: "Review",
          usage: { total_tokens: 48_000, tool_uses: 12, duration_ms: 240_000 },
          last_tool_name: "Grep",
        }),
      ),
      [
        {
          _tag: "TaskProgressed",
          task: "a1",
          run: "r1",
          label: "Review",
          usage: { tokens: 48_000, tools: 12, durationMs: 240_000 },
          lastTool: "Grep",
          summary: null,
        },
      ],
    )
  })

  it("reads a change of a task, its status as Claude Code names it", () => {
    assert.deepStrictEqual(
      eventsOf(
        system("task_updated", {
          task_id: "a1",
          run_id: "r1",
          patch: { status: "killed", end_time: 9, error: "gone", is_backgrounded: true },
        }),
      ),
      [
        {
          _tag: "TaskChanged",
          task: "a1",
          run: "r1",
          status: "killed",
          label: null,
          endedAt: 9,
          error: "gone",
          background: true,
        },
      ],
    )
  })

  it("reads a report, and a restart of the process that found it orphaned", () => {
    const report = {
      task_id: "b1",
      run_id: "r2",
      tool_use_id: "u2",
      status: "stopped",
      output_file: "/tmp/b1.output",
      summary: "Watch the checks finished",
      usage: { total_tokens: 0, tool_uses: 0, duration_ms: 540_000 },
      duration_ms: 539_000,
    }
    assert.deepStrictEqual(eventsOf(system("task_notification", report)), [
      {
        _tag: "TaskReported",
        task: "b1",
        run: "r2",
        toolUse: "u2",
        status: "stopped",
        restart: false,
        summary: "Watch the checks finished",
        outputFile: "/tmp/b1.output",
        usage: { tokens: 0, tools: 0, durationMs: 540_000 },
        durationMs: 539_000,
        hidden: false,
      },
    ])
    const [restarted] = eventsOf(
      system("task_notification", { ...report, reason: "worker_restart" }),
    )
    assert.isTrue(restarted?._tag === "TaskReported" && restarted.restart)
  })

  it("reads the calls of a subagent, and lets its text out", () => {
    assert.deepStrictEqual(
      eventsOf(
        sent({
          type: "assistant",
          parent_tool_use_id: "u1",
          agent_id: "a1",
          message: {
            content: [
              { type: "text", text: "Looking" },
              { type: "tool_use", id: "c1", name: "Bash", input: { command: "rg catch" } },
              { type: "tool_use", id: "c2", name: "Read", input: { file_path: "a.ts" } },
            ],
          },
        }),
      ),
      [
        {
          _tag: "TaskCalled",
          agentId: "a1",
          parentToolUse: "u1",
          toolUse: "c1",
          tool: "Bash",
          command: "rg catch",
        },
        {
          _tag: "TaskCalled",
          agentId: "a1",
          parentToolUse: "u1",
          toolUse: "c2",
          tool: "Read",
          command: null,
        },
      ],
    )
  })

  it("reads what a subagent's call answered, and a command that dies with its agent", () => {
    assert.deepStrictEqual(
      eventsOf(
        sent({
          type: "user",
          parent_tool_use_id: "u1",
          agent_id: "a1",
          tool_use_result: {
            stdout: "",
            stderr: "",
            interrupted: false,
            backgroundTaskId: "b9",
            backgroundEndsWithFinalResponse: true,
          },
          message: { content: [{ type: "tool_result", tool_use_id: "c1", content: "running" }] },
        }),
      ),
      [
        {
          _tag: "TaskAnswered",
          agentId: "a1",
          parentToolUse: "u1",
          toolUse: "c1",
          isError: false,
          settled: "background",
          endsWithOwner: true,
        },
      ],
    )
  })

  it("follows a result of the conversation with what it says of its task", () => {
    const events = eventsOf(
      sent({
        type: "user",
        parent_tool_use_id: null,
        tool_use_result: { status: "async_launched", agentId: "a1", description: "Review" },
        message: { content: [{ type: "tool_result", tool_use_id: "u1", content: "launched" }] },
      }),
    )
    assert.deepStrictEqual(
      events.map((event) => event._tag),
      ["ToolResult", "CallAnswered"],
    )
    assert.deepStrictEqual(events[1], {
      _tag: "CallAnswered",
      toolUse: "u1",
      settled: "background",
    })
  })

  it("tells nothing settled of two results that share one structured result", () => {
    const events = eventsOf(
      sent({
        type: "user",
        parent_tool_use_id: null,
        tool_use_result: { status: "completed" },
        message: {
          content: [
            { type: "tool_result", tool_use_id: "u1", content: "a" },
            { type: "tool_result", tool_use_id: "u2", content: "b" },
          ],
        },
      }),
    )
    assert.deepStrictEqual(
      events.flatMap((event) => (event._tag === "CallAnswered" ? [event.settled] : [])),
      [null, null],
    )
  })

  it("reads a subagent's retries, and leaves the other progress of a tool", () => {
    assert.deepStrictEqual(
      eventsOf(
        sent({
          type: "tool_progress",
          tool_use_id: "u1",
          tool_name: "Agent",
          parent_tool_use_id: null,
          elapsed_time_seconds: 60,
          subagent_retry: {
            agent_id: "a1",
            attempt: 3,
            max_retries: 10,
            retry_delay_ms: 8_000,
            error_status: 529,
            error_category: "overloaded",
          },
        }),
      ),
      [{ _tag: "TaskRetrying", agentId: "a1", attempt: 3, of: 10, status: 529 }],
    )
    assert.deepStrictEqual(
      eventsOf(
        sent({
          type: "tool_progress",
          tool_use_id: "u1",
          tool_name: "Bash",
          parent_tool_use_id: null,
          elapsed_time_seconds: 3,
        }),
      ),
      [],
    )
  })

  it("reads the compaction: under way, over, failed", () => {
    assert.deepStrictEqual(eventsOf(system("status", { status: "compacting" })), [
      { _tag: "Compacting", on: true, error: null },
    ])
    assert.deepStrictEqual(eventsOf(system("status", { status: null })), [
      { _tag: "Compacting", on: false, error: null },
    ])
    assert.deepStrictEqual(eventsOf(system("status", { status: "requesting" })), [
      { _tag: "Compacting", on: false, error: null },
    ])
    assert.deepStrictEqual(
      eventsOf(system("status", { status: null, compact_result: "failed", compact_error: "no" })),
      [{ _tag: "Compacting", on: false, error: "no" }],
    )
    assert.deepStrictEqual(
      eventsOf(
        system("compact_boundary", {
          compact_metadata: { trigger: "auto", pre_tokens: 162_000, post_tokens: 24_000 },
        }),
      ),
      [{ _tag: "Compacted", before: 162_000, after: 24_000 }],
    )
  })

  it("reads a call to the API that is tried again", () => {
    assert.deepStrictEqual(
      eventsOf(
        system("api_retry", {
          attempt: 2,
          max_retries: 10,
          retry_delay_ms: 8_000,
          error_status: 529,
          error: "overloaded",
        }),
      ),
      [{ _tag: "Retrying", attempt: 2, of: 10, inMs: 8_000, status: 529 }],
    )
  })

  it("reads a missing field as nothing, and a field of the wrong type as missing", () => {
    assert.deepStrictEqual(eventsOf(system("task_started", { description: "no id" })), [])
    const [started] = eventsOf(
      system("task_started", {
        task_id: "a1",
        run_id: 7,
        description: ["not", "a", "text"],
        is_backgrounded: "yes",
        task_type: null,
      }),
    )
    assert.deepStrictEqual(started, {
      _tag: "TaskStarted",
      task: "a1",
      run: null,
      toolUse: null,
      parent: null,
      type: null,
      agentType: null,
      label: "",
      workflow: null,
      background: null,
      hidden: false,
    })
    const [progressed] = eventsOf(
      system("task_progress", { task_id: "a1", usage: { total_tokens: "many" } }),
    )
    assert.isTrue(progressed?._tag === "TaskProgressed" && progressed.usage === null)
    const [running] = eventsOf(system("background_tasks_changed", { tasks: "none" }))
    assert.deepStrictEqual(running, { _tag: "TasksRunning", tasks: [] })
    assert.deepStrictEqual(eventsOf(system("api_retry", { attempt: "2" })), [])
  })

  it("says nothing of a subtype it does not know, and names it for the journal", () => {
    const future = system("task_teleported", { task_id: "a1" })
    assert.deepStrictEqual(eventsOf(future), [])
    assert.strictEqual(unreadOf(future), "system/task_teleported")
    assert.strictEqual(
      unreadOf(sent({ type: "tool_use_summary", summary: "x" })),
      "tool_use_summary",
    )
    assert.isNull(unreadOf(system("task_started", { task_id: "a1" })))
    assert.isNull(unreadOf(sent({ type: "assistant", parent_tool_use_id: null, message: {} })))
  })
})

describe("settledOf", () => {
  it("reads each form of a call that answered", () => {
    assert.strictEqual(settledOf({ status: "async_launched", agentId: "a1" }), "background")
    assert.strictEqual(
      settledOf({ stdout: "", interrupted: false, backgroundTaskId: "b1" }),
      "background",
    )
    assert.strictEqual(
      settledOf({ stdout: "", interrupted: false, backgroundedByUser: true }),
      "background",
    )
    assert.strictEqual(
      settledOf({ stdout: "", interrupted: true, timedOutAfterMs: 120_000 }),
      "background",
    )
    assert.strictEqual(settledOf({ stdout: "ok", stderr: "", interrupted: false }), "ended")
    assert.strictEqual(settledOf({ status: "completed", content: [] }), "ended")
    assert.isNull(settledOf({ detachedToolCall: true }))
    assert.isNull(settledOf({ status: "remote_launched" }))
    assert.isNull(settledOf("text"))
    assert.isNull(settledOf(undefined))
  })
})
