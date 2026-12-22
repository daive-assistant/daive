import { ME_GRANT, type Session, type TaskEnded } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Fiber, Redacted, Stream } from "effect"
import {
  WORK_CHECKS_END,
  WORK_TESTS_END,
} from "../../../src/server/sessions/adapters/scripted/conversations/workUnderWay.ts"
import { Secrets } from "../../../src/server/settings/index.ts"
import { coreClient, HeldSessions, Scripted, TestApp } from "../../../src/testing/index.ts"
import {
  conversation as conversationOf,
  eventually,
  keyOf,
  taskLabelled,
  tasksWhen,
  threadWhen,
} from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

/*
 * The tasks of a session over RPC (spec 04, steps 3 and 5): what they are, what Claude waits on, a
 * stop, a send to the background, and the thread of a subagent.
 */

/** An agent in the background, and a command Claude waits on in the foreground. */
const WAITS = conversation("tasks-waits", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Reviewer",
        detail: "general-purpose",
        steps: [step.waitCue({ name: "never" })],
      }),
      step.task({
        kind: "shell",
        label: "sleep 60",
        background: false,
        steps: [step.waitCue({ name: "never" })],
      }),
      step.say("Done waiting."),
    ],
  ],
})

/** An agent in the background that started a command of its own. */
const NESTS = conversation("tasks-nest", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Parent",
        steps: [
          step.task({ kind: "shell", label: "child", steps: [step.waitCue({ name: "never" })] }),
          step.waitCue({ name: "never" }),
        ],
      }),
      step.say("Started."),
    ],
  ],
})

/** More tasks than the book keeps once they ended: each ends at once. */
const MANY = conversation("tasks-many", {
  turns: [
    [
      ...Array.from({ length: 210 }, (_, index) =>
        step.task({ kind: "shell", label: `job ${index}`, end: { state: "done" } }),
      ),
      step.say("All ran."),
    ],
  ],
})

/** The cue that ends the watch of the checks. */
const CHECKS_END = "reports-checks-end"

/**
 * The API tried again, the conversation made room for, and a watch of the checks in the
 * background: once it ends, Claude answers by itself.
 */
const REPORTS = conversation("tasks-reports", {
  turns: [
    [
      step.retry({ attempt: 1, of: 10, inMs: 400, status: 529 }),
      step.compact({ before: 162_000, after: 24_000 }),
      step.task({
        kind: "monitor",
        label: "Watch the checks",
        detail: "gh pr checks --watch",
        steps: [step.waitCue({ name: CHECKS_END })],
        end: { state: "done", summary: "The checks passed." },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The checks passed. I merge the last fixup.")],
      }),
      step.say("I watch the checks."),
    ],
  ],
})

/** The cues that let the agent of `tasks-thread` call its second tool, then end. */
const THREAD_READS = "thread-reads"
const THREAD_ENDS = "thread-ends"

/** An agent that calls a tool, waits, calls another, then answers; and a command beside it. */
const THREADED = conversation("tasks-thread", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Look for swallowed errors",
        steps: [
          step.tool({ tool: "Grep", input: { pattern: "catch \\(" }, result: "18 matches" }),
          step.waitCue({ name: THREAD_READS }),
          step.tool({ tool: "Read", input: { file_path: "src/queue.ts" }, result: "read" }),
          step.waitCue({ name: THREAD_ENDS }),
          step.say("Two errors are swallowed."),
        ],
        end: { state: "done", summary: "Two errors are swallowed." },
      }),
      step.task({ kind: "shell", label: "pnpm dev", steps: [step.waitCue({ name: "never" })] }),
      step.say("I look for them."),
    ],
  ],
})

/** What the thread of the agent of `tasks-thread` holds once it ended. */
const THREAD_WHOLE = [
  "UserMessage: Look for swallowed errors",
  "ToolUse",
  "ToolResult: 18 matches",
  "ToolUse",
  "ToolResult: read",
  "AssistantText: Two errors are swallowed.",
]

/** A secret of the vault, which a command prints. */
const PRINTED_SECRET = "printed-secret-3c9e71b2d5a8"

/** The cues that end the two commands of `tasks-prints`. */
const PRINTS_END = "prints-end"
const PRINTS_BAD_END = "prints-bad-end"

/** Two commands that print, an agent that prints nothing, and what each is told at its end. */
const PRINTS = conversation("tasks-prints", {
  turns: [
    [
      step.task({
        kind: "shell",
        label: "pnpm dev",
        steps: [
          step.output(`\u001b[32mready\u001b[0m in 412 ms\nprogress 10%\rprogress 100%\n`),
          step.output(`key: ${PRINTED_SECRET}\n`),
          step.waitCue({ name: PRINTS_END }),
        ],
        end: { state: "done", summary: "Stopped." },
      }),
      step.task({
        kind: "shell",
        label: "vite preview",
        steps: [step.waitCue({ name: PRINTS_BAD_END })],
        end: { state: "done", summary: "Stopped." },
      }),
      step.task({ kind: "agent", label: "Looker", steps: [step.waitCue({ name: "never" })] }),
      step.say("They run."),
    ],
  ],
})

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ conversations: [WAITS, NESTS, MANY, REPORTS, THREADED, PRINTS] }), {
  excludeTestServices: true,
})("the tasks of a session", (it) => {
  describe("what they are", () => {
    it.effect(
      "lists them, tells what Claude waits on once it lasts, and sends it to the background",
      () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          // A session that never worked has none, and says so at once.
          const none = yield* tasksWhen(client.WatchSessionTasks({ id }), () => true)
          assert.deepStrictEqual([none.tasks.size, none.holdup], [0, null])

          yield* client.SendToSession({ id, text: "/conversation tasks-waits" })
          const waiting = yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (held) => held.holdup !== null,
          )
          // The agent works in the background; the command is what Claude waits on, not a task.
          const reviewer = taskLabelled(waiting, "Reviewer")
          assert.deepStrictEqual(
            [reviewer?.kind, reviewer?.state, reviewer?.background, reviewer?.detail],
            ["agent", "working", true, "general-purpose"],
          )
          assert.isUndefined(taskLabelled(waiting, "sleep 60"))
          const holdup = waiting.holdup
          if (holdup === null) return yield* Effect.die("Claude waits on nothing.")
          assert.deepStrictEqual(
            [holdup.tool, holdup.label, holdup.task, holdup.canBackground],
            ["Bash", "sleep 60", null, true],
          )

          // Sent to the background: Claude speaks again, the command goes on there.
          yield* client.BackgroundSessionTask({ id, toolUse: holdup.toolUse })
          const turn = yield* conversationOf(client.WatchSession({ id }))
          assert.include(turn, "AssistantText: Done waiting.")
          const moved = yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (held) => taskLabelled(held, "sleep 60") !== undefined && held.holdup === null,
          )
          assert.deepStrictEqual(
            [taskLabelled(moved, "sleep 60")?.background, taskLabelled(moved, "sleep 60")?.state],
            [true, "working"],
          )
          // Once more: it is there already, which is what was asked.
          yield* client.BackgroundSessionTask({ id, toolUse: holdup.toolUse })
          // A call Claude does not wait on.
          const unknown = yield* Effect.flip(
            client.BackgroundSessionTask({ id, toolUse: "no-such-call" }),
          )
          assert.strictEqual(keyOf(unknown), "core.sessions.taskNotForeground")
          const session = yield* (yield* HeldSessions).get(id)
          assert.strictEqual(session.background, 2)
        }),
    )
  })

  describe("a stop", () => {
    it.effect("stops a task and what it started, once, whoever asks twice at once", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        yield* client.SendToSession({ id, text: "/conversation tasks-nest" })
        const started = yield* tasksWhen(
          client.WatchSessionTasks({ id }),
          (held) => taskLabelled(held, "child") !== undefined,
        )
        const parent = taskLabelled(started, "Parent")
        const child = taskLabelled(started, "child")
        if (parent === undefined || child === undefined) return yield* Effect.die("no tasks")
        assert.strictEqual(child.parent, parent.id)

        // Two tabs, two clicks: the second finds it ended.
        yield* Effect.all(
          [
            client.StopSessionTask({ id, task: parent.id }),
            client.StopSessionTask({ id, task: parent.id }),
          ],
          { concurrency: "unbounded" },
        )
        const stopped = yield* tasksWhen(
          client.WatchSessionTasks({ id }),
          (held) =>
            held.tasks.size === 2 &&
            [...held.tasks.values()].every((task) => task.state !== "working"),
        )
        assert.deepStrictEqual(
          ["Parent", "child"].map((label) => {
            const task = taskLabelled(stopped, label)
            return [task?.state, task?.cause]
          }),
          [
            ["stopped", "me"],
            ["stopped", "me"],
          ],
        )
        // Again: nothing to do. A task it never had is refused.
        yield* client.StopSessionTask({ id, task: parent.id })
        const unknown = yield* Effect.flip(client.StopSessionTask({ id, task: "no-such-task" }))
        assert.strictEqual(keyOf(unknown), "core.sessions.taskUnknown")
        const gone = yield* Effect.flip(client.StopSessionTask({ id: "nobody", task: parent.id }))
        assert.strictEqual(keyOf(gone), "core.sessions.unknown")
      }),
    )
  })

  describe("the thread of a subagent", () => {
    it.effect("is read only while someone reads it: during the task, as it goes, and after", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        yield* client.SendToSession({ id, text: "/conversation tasks-thread" })
        const started = yield* tasksWhen(
          client.WatchSessionTasks({ id }),
          (held) => taskLabelled(held, "pnpm dev") !== undefined,
        )
        const agent = taskLabelled(started, "Look for swallowed errors")
        const shell = taskLabelled(started, "pnpm dev")
        if (agent === undefined || shell === undefined) return yield* Effect.die("no tasks")
        while (!hub.waitedFor.includes(THREAD_READS)) yield* Effect.sleep("5 millis")
        // It worked, and nobody looked: nothing was read.
        assert.notInclude(hub.threadsRead, `${id}/${agent.id}`)

        // During the task: what Claude asked it, and its first call.
        const during = yield* threadWhen(
          client.WatchSessionTask({ id, task: agent.id }),
          (lines) => lines.length >= 3,
        )
        assert.deepStrictEqual(during, THREAD_WHOLE.slice(0, 3))

        // One reader from now on: what comes next is added to what it holds.
        const reads = hub.threadsRead.length
        const whole = yield* threadWhen(
          client.WatchSessionTask({ id, task: agent.id }),
          (lines) => lines.length === THREAD_WHOLE.length,
        ).pipe(Effect.forkChild)
        while (hub.threadsRead.length === reads) yield* Effect.sleep("5 millis")
        yield* hub.happen(THREAD_READS)
        while (!hub.waitedFor.includes(THREAD_ENDS)) yield* Effect.sleep("5 millis")
        yield* hub.happen(THREAD_ENDS)
        assert.deepStrictEqual(yield* Fiber.join(whole), THREAD_WHOLE)

        // After: it still reads.
        yield* tasksWhen(
          client.WatchSessionTasks({ id }),
          (held) => taskLabelled(held, "Look for swallowed errors")?.state === "done",
        )
        const after = yield* threadWhen(client.WatchSessionTask({ id, task: agent.id }), () => true)
        assert.deepStrictEqual(after, THREAD_WHOLE)

        // A command keeps no thread; a task Claude Code keeps nothing of has an empty one.
        const none = yield* Effect.flip(
          client.WatchSessionTask({ id, task: shell.id }).pipe(Stream.runHead),
        )
        assert.strictEqual(keyOf(none), "core.sessions.taskNoThread")
        const empty = yield* threadWhen(
          client.WatchSessionTask({ id, task: "no-such-task" }),
          () => true,
        )
        assert.deepStrictEqual(empty, [])
        const gone = yield* Effect.flip(
          client.WatchSessionTask({ id: "nobody", task: agent.id }).pipe(Stream.runHead),
        )
        assert.strictEqual(keyOf(gone), "core.sessions.unknown")
      }),
    )
  })

  describe("what the conversation says", () => {
    it.effect(
      "says why it is slowed down, that it made room, and a report's line before Claude goes on",
      () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const hub = yield* Scripted
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          // What slows it down, as each change of the session tells it.
          const delays = yield* client.WatchSessions().pipe(
            Stream.map(
              (all: ReadonlyArray<Session>) =>
                all.find((one) => one.id === id)?.delay?._tag ?? null,
            ),
            Stream.changes,
            Stream.takeUntil((delay) => delay === "Retrying"),
            Stream.runCollect,
            Effect.forkChild,
          )
          yield* client.SendToSession({ id, text: "/conversation tasks-reports" })
          const turn = yield* conversationOf(client.WatchSession({ id }))
          assert.deepStrictEqual(
            turn.map((line) => line.replace(/scripted-task-\d+/, "<id>")),
            [
              "UserMessage: /conversation tasks-reports",
              "SessionNotice: core.sessions.compacted",
              "ToolUse",
              "ToolResult: Command running in background with ID: <id>.",
              "AssistantText: I watch the checks.",
              "TurnFinished",
            ],
          )
          assert.include([...(yield* Fiber.join(delays))], "Retrying")
          // Its turn ended: nothing slows it down any more.
          const after = yield* (yield* HeldSessions).get(id)
          assert.strictEqual(after.delay ?? null, null)

          // The watch ends: its line comes first, then what Claude says of it by itself.
          while (!hub.waitedFor.includes(CHECKS_END)) yield* Effect.sleep("5 millis")
          yield* hub.happen(CHECKS_END)
          const entries = yield* client.WatchSession({ id }).pipe(
            Stream.takeUntil(
              ({ event }) => event._tag === "AssistantText" && event.text.startsWith("The checks"),
            ),
            Stream.runCollect,
          )
          const tail = [...entries].slice(-2).map(({ event }) => event._tag)
          assert.deepStrictEqual(tail, ["TaskEnded", "AssistantText"])
          const line = [...entries].at(-2)?.event as TaskEnded
          assert.deepStrictEqual(
            [line.kind, line.label, line.state, line.cause, line.summary],
            ["monitor", "Watch the checks", "done", null, "The checks passed."],
          )
        }),
    )
  })

  describe("the work under way of the sandbox", () => {
    it.effect("writes the line of the checks' end before Claude answers it by itself", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        yield* client.SendToSession({ id, text: "/conversation work-under-way" })
        for (const cue of [WORK_CHECKS_END, WORK_TESTS_END]) {
          while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("5 millis")
          yield* hub.happen(cue)
        }
        const entries = [
          ...(yield* client.WatchSession({ id }).pipe(
            Stream.takeUntil(
              ({ event }) =>
                event._tag === "AssistantText" && event.text.startsWith("The checks passed"),
            ),
            Stream.runCollect,
          )),
        ]
        const line = entries.findIndex(
          ({ event }) => event._tag === "TaskEnded" && event.label === "Watch the checks",
        )
        // Its line is there before Claude answers it, on its own.
        assert.isAbove(line, -1)
        assert.isBelow(line, entries.length - 1)
        assert.include(
          entries.map(({ event }) =>
            event._tag === "SessionNotice" && "key" in event.text ? event.text.key : null,
          ),
          "core.sessions.compacted",
        )
      }),
    )
  })

  describe("many", () => {
    // 210 tasks, each its report's line in the conversation: more than the default under load.
    it.effect(
      "keeps the 200 that ended last",
      () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          yield* client.SendToSession({ id, text: "/conversation tasks-many" })
          yield* conversationOf(client.WatchSession({ id }))
          const held = yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (all) =>
              all.tasks.size === 200 &&
              [...all.tasks.values()].every((task) => task.state === "done"),
          )
          assert.isUndefined(taskLabelled(held, "job 0"))
          assert.isDefined(taskLabelled(held, "job 209"))
        }),
      20_000,
    )
  })
  describe("the output of a command", () => {
    it.effect(
      "is read clean and scrubbed while it runs, and from its report's file once the process gives none",
      () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const hub = yield* Scripted
          yield* (yield* Secrets).set("core", "printed", Redacted.make(PRINTED_SECRET))
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          yield* client.SendToSession({ id, text: "/conversation tasks-prints" })
          const started = yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (held) => held.tasks.size === 3,
          )
          const dev = taskLabelled(started, "pnpm dev")
          const preview = taskLabelled(started, "vite preview")
          const looker = taskLabelled(started, "Looker")
          if (dev === undefined || preview === undefined || looker === undefined) {
            return yield* Effect.die("no tasks")
          }
          const read = (task: string) => client.ReadSessionTaskOutput({ id, task })

          // While it runs: no colors, the last state of a redrawn line, no secret.
          const live = yield* eventually(read(dev.id), (output) => output.text.includes("key:"))
          assert.deepStrictEqual(
            [live.text, live.available, live.truncated],
            ["ready in 412 ms\nprogress 100%\nkey: •••\n", true, false],
          )
          assert.notInclude(live.text, PRINTED_SECRET)
          // What nothing printed reads empty, and is there.
          const quiet = yield* read(preview.id)
          assert.deepStrictEqual([quiet.text, quiet.available], ["", true])
          // An agent has a thread, not an output; a task Daive never saw, or a session, is refused.
          const agent = yield* read(looker.id)
          assert.deepStrictEqual([agent.text, agent.available], ["", false])
          const unknown = yield* Effect.flip(read("no-such-task"))
          assert.strictEqual(keyOf(unknown), "core.sessions.taskUnknown")
          const gone = yield* Effect.flip(
            client.ReadSessionTaskOutput({ id: "nobody", task: dev.id }),
          )
          assert.strictEqual(keyOf(gone), "core.sessions.unknown")

          // Both end; the report of the second names a file Daive does not read.
          const named = hub.outputFileOf
          hub.outputFileOf = (session, task) =>
            task === preview.id ? "/etc/hosts" : named(session, task)
          try {
            yield* hub.happen(PRINTS_END)
            yield* hub.happen(PRINTS_BAD_END)
            yield* tasksWhen(
              client.WatchSessionTasks({ id }),
              (held) =>
                taskLabelled(held, "pnpm dev")?.state === "done" &&
                taskLabelled(held, "vite preview")?.state === "done",
            )
            // The process gives nothing (its hidden method is missing): the file of the report answers.
            hub.hiddenTaskOutput = false
            const filed = yield* read(dev.id)
            assert.deepStrictEqual([filed.text, filed.available], [live.text, true])
            const refused = yield* Effect.flip(read(preview.id))
            assert.strictEqual(keyOf(refused), "core.sessions.outputRefused")
            // Nothing says where it is kept: it is no longer available.
            const lost = yield* read(looker.id)
            assert.isFalse(lost.available)
          } finally {
            hub.hiddenTaskOutput = true
            hub.outputFileOf = named
          }
        }),
    )
  })
})
