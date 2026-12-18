import { ME_GRANT } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import {
  conversation as conversationOf,
  FIXTURE_PLUGINS,
  keyOf,
  taskLabelled,
  tasksWhen,
} from "../../helpers.ts"

/*
 * The tasks of a session over RPC (spec 04, step 3): what they are, what Claude waits on, a stop
 * and a send to the background.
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

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ conversations: [WAITS, NESTS, MANY] }), { excludeTestServices: true })(
  "the tasks of a session",
  (it) => {
    describe("what they are", () => {
      it.effect(
        "lists them, tells what Claude waits on once it lasts, and sends it to the background",
        () =>
          Effect.gen(function* () {
            const client = yield* coreClient
            const { id } = yield* (yield* HeldSessions).create({
              grant: ME_GRANT,
              cwd: FIXTURE_PLUGINS,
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
            cwd: FIXTURE_PLUGINS,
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

    describe("many", () => {
      it.effect("keeps the 200 that ended last", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FIXTURE_PLUGINS,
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
      )
    })
  },
)
