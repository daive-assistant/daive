import { Allow, type PermissionDecision, type PermissionRequest } from "@daive/sdk/contracts"
import { conversation, type ScriptedConversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Queue, type Scope, Stream } from "effect"
import { Home } from "../../../../src/server/platform/index.ts"
import {
  WORK_MANY,
  WORK_MANY_TASKS,
  WORK_RECEIVERS_ASK,
  WORK_SENDERS_END,
  workUnderWay,
} from "../../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import {
  ClaudeCode,
  type ConversationEvent,
  ScriptedClaudeCode,
  ScriptedHub,
} from "../../../../src/server/sessions/index.ts"
import { GitRunner } from "../../../../src/server/workspaces/index.ts"

/*
 * The tasks of the scripted Claude Code (spec 04, step 2): what `step.task` and its companions
 * play, as the port carries it, in the order a real Claude Code tells it.
 */

const NoGit = Layer.succeed(
  GitRunner,
  GitRunner.of({ run: () => Effect.succeed({ stdout: "", exitCode: 0, truncated: false }) }),
)

const claudeAt = (
  home: string,
  hub: ScriptedHub,
  conversations: ReadonlyArray<ScriptedConversation>,
) =>
  ScriptedClaudeCode.layer({ hub, pace: 0, conversations }).pipe(
    Layer.provide([Home.layerAt(home), NoGit]),
  )

/** One line per event that says something of the conversation or of its tasks. */
const lineOf = (event: ConversationEvent): string | null => {
  switch (event._tag) {
    case "AssistantText":
      return `Text: ${event.text}`
    case "ToolUse":
      return `ToolUse ${event.id} ${event.tool}`
    case "ToolResult":
      return `ToolResult ${event.id}${event.isError ? " error" : ""}: ${event.text}`
    case "CallAnswered":
      return `CallAnswered ${event.toolUse} ${event.settled}`
    case "TaskStarted":
      return `TaskStarted ${event.task} ${event.label} by ${event.toolUse}, parent ${event.parent}, ${event.type}, ${event.background ? "background" : "foreground"}`
    case "TaskCalled":
      return `TaskCalled ${event.agentId} ${event.tool} under ${event.parentToolUse}`
    case "TaskAnswered":
      return `TaskAnswered ${event.agentId} ${event.toolUse} ${event.settled}`
    case "TaskProgressed":
      return `TaskProgressed ${event.task} ${event.usage?.tokens} ${event.usage?.tools} ${event.lastTool}`
    case "TaskRetrying":
      return `TaskRetrying ${event.agentId} ${event.attempt} of ${event.of} (${event.status})`
    case "TaskChanged":
      return `TaskChanged ${event.task} ${event.status} ${event.background}`
    case "TaskReported":
      return `TaskReported ${event.task} ${event.status}: ${event.summary}`
    case "TasksRunning":
      return `TasksRunning [${event.tasks.map((one) => one.task).join(", ")}]`
    case "Compacting":
      return `Compacting ${event.on}`
    case "Compacted":
      return `Compacted ${event.before} → ${event.after}`
    case "Retrying":
      return `Retrying ${event.attempt} of ${event.of} in ${event.inMs} (${event.status})`
    case "TurnFinished":
      return "TurnFinished"
    default:
      return null
  }
}

/** A conversation opened on the scripted Claude Code, whose events are recorded as they come. */
const opened = (options: { readonly id: string; readonly perTaskStopAffordance?: boolean }) =>
  Effect.gen(function* () {
    const claude = yield* ClaudeCode
    const asks = yield* Queue.unbounded<PermissionRequest>()
    const answers = yield* Queue.unbounded<PermissionDecision>()
    const chat = yield* claude.open({
      cwd: "/tmp",
      sessionId: options.id,
      resume: false,
      permissionMode: "default",
      tools: [],
      plugins: [],
      perTaskStopAffordance: options.perTaskStopAffordance,
      ask: (request) => Effect.andThen(Queue.offer(asks, request), Queue.take(answers)),
    })
    const events: Array<ConversationEvent> = []
    yield* Effect.forkChild(
      Stream.runForEach(chat.events, (one) => Effect.sync(() => void events.push(one))),
    )
    const lines = () => events.flatMap((one) => lineOf(one) ?? [])
    /** Waits until the lines hold `line`, as many times as asked. */
    const seen = (line: string | RegExp, times = 1) =>
      Effect.gen(function* () {
        const count = () =>
          lines().filter((one) => (typeof line === "string" ? one === line : line.test(one))).length
        while (count() < times) yield* Effect.sleep("2 millis")
      })
    /** The id of the task started with `label`. */
    const idOf = (label: string) => {
      const started = events.find((one) => one._tag === "TaskStarted" && one.label === label)
      return started?._tag === "TaskStarted" ? started.task : `<no ${label}>`
    }
    /** The call that started the task started with `label`. */
    const callOf = (label: string) => {
      const started = events.find((one) => one._tag === "TaskStarted" && one.label === label)
      return started?._tag === "TaskStarted" ? (started.toolUse ?? "") : `<no ${label}>`
    }
    /** The lines about the task `task` (its start, its calls, its end), in order. */
    const about = (task: string) =>
      lines().filter((one) => one.split(" ")[1] === task || one.includes(`${task} `))
    return { chat, events, lines, seen, idOf, callOf, about, asks, answers }
  })

/** The lines of the conversation itself: what it says and calls, and its turns' ends. */
const spoken = (lines: ReadonlyArray<string>) =>
  lines.filter((line) => /^(Text|ToolUse|ToolResult|CallAnswered|TurnFinished)/.test(line))

const ALL = conversation("all-tasks", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Review",
        steps: [
          step.task({
            kind: "shell",
            label: "rg catch",
            detail: 'rg "catch" src',
            background: false,
            steps: [step.output("src/queue.ts:42\n")],
            end: { state: "done", summary: "1 match" },
          }),
          step.progress({ tokens: 4_800, tools: 2, lastTool: "Bash" }),
          step.retryAgent({ attempt: 1, of: 10, status: 529 }),
          step.say("One error is swallowed."),
          step.waitCue({ name: "review-ends" }),
        ],
        end: { state: "done", summary: "One error is swallowed." },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The review ended.")],
      }),
      step.task({
        kind: "agent",
        label: "Flaky",
        orphan: true,
        steps: [step.waitCue({ name: "flaky-fails" })],
        end: { state: "failed", summary: "API Error: overloaded" },
      }),
      step.task({
        kind: "shell",
        label: "vite preview",
        steps: [step.waitCue({ name: "preview-ends" })],
        end: { state: "silent" },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [step.say("The preview ended.")],
      }),
      step.task({
        kind: "shell",
        label: "pnpm test",
        background: false,
        steps: [
          step.waitCue({ name: "tests-sent" }),
          step.background(),
          step.waitCue({ name: "tests-end" }),
        ],
        end: { state: "done", summary: "214 passed" },
      }),
      step.say("The tests run in the background."),
    ],
  ],
})

const FOREGROUND = conversation("foreground", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Watcher",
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

const NESTED = conversation("nested", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Parent",
        steps: [
          step.task({ kind: "shell", label: "child", steps: [step.waitCue({ name: "never" })] }),
          step.task({
            kind: "shell",
            label: "inner",
            background: false,
            steps: [step.waitCue({ name: "never" })],
          }),
        ],
      }),
      step.say("Started."),
      step.compact({ before: 162_000, after: 24_000 }),
      step.retry({ attempt: 2, of: 10, inMs: 5, status: 529 }),
    ],
  ],
})

/** Runs `body` on a scripted Claude Code that plays `conversations`, on a home of its own. */
const onClaude = <A, E>(
  conversations: ReadonlyArray<ScriptedConversation>,
  body: (
    hub: ScriptedHub,
    home: string,
  ) => Effect.Effect<A, E, ClaudeCode | Scope.Scope | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-tasks-" })
    const hub = new ScriptedHub()
    return yield* body(hub, home).pipe(
      Effect.provide(claudeAt(home, hub, conversations)),
      Effect.scoped,
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Holds until a session waits on `cue`, then lets it go. */
const happen = (hub: ScriptedHub, cue: string) =>
  Effect.gen(function* () {
    while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("2 millis")
    yield* hub.happen(cue)
  })

describe("the tasks of the scripted Claude Code", () => {
  it.live(
    "plays an agent and its child, a retry, a failure, a silent end, a command sent to the background, and answers by itself in the order the tasks ended",
    () =>
      onClaude([ALL], (hub, home) =>
        Effect.gen(function* () {
          const { chat, lines, seen, idOf, callOf, about } = yield* opened({
            id: "s1",
            perTaskStopAffordance: true,
          })
          yield* chat.send("/conversation all-tasks")
          // The turn waits on the tests, in the foreground, until they go to the background.
          yield* seen(/^TaskStarted .* pnpm test /)
          yield* happen(hub, "tests-sent")
          yield* seen("TurnFinished")
          const review = idOf("Review")
          const rg = idOf("rg catch")
          const flaky = idOf("Flaky")
          const preview = idOf("vite preview")
          const tests = idOf("pnpm test")
          assert.deepStrictEqual(spoken(lines()), [
            `ToolUse ${callOf("Review")} Agent`,
            `ToolResult ${callOf("Review")}: Async agent launched successfully.`,
            `CallAnswered ${callOf("Review")} background`,
            `ToolUse ${callOf("Flaky")} Agent`,
            `ToolResult ${callOf("Flaky")}: Async agent launched successfully.`,
            `CallAnswered ${callOf("Flaky")} background`,
            `ToolUse ${callOf("vite preview")} Bash`,
            `ToolResult ${callOf("vite preview")}: Command running in background with ID: ${preview}.`,
            `CallAnswered ${callOf("vite preview")} background`,
            `ToolUse ${callOf("pnpm test")} Bash`,
            `ToolResult ${callOf("pnpm test")}: Command running in background with ID: ${tests}.`,
            `CallAnswered ${callOf("pnpm test")} background`,
            "Text: The tests run in the background.",
            "TurnFinished",
          ])
          // Sent to the background: its call answers, then it moves, then the list says so.
          const sent = lines().indexOf(`CallAnswered ${callOf("pnpm test")} background`)
          assert.deepStrictEqual(lines().slice(sent + 1, sent + 3), [
            `TaskChanged ${tests} null true`,
            `TasksRunning [${review}, ${flaky}, ${preview}, ${tests}]`,
          ])

          // The agent, its command of the foreground, what it counted and its retry.
          yield* seen(`TaskRetrying ${review} 1 of 10 (529)`)
          assert.deepStrictEqual(about(review).slice(0, 2), [
            `TaskStarted ${review} Review by ${callOf("Review")}, parent null, local_agent, background`,
            `TaskCalled ${review} Bash under ${callOf("Review")}`,
          ])
          const rgStarted = lines().find((line) => line.startsWith(`TaskStarted ${rg} `)) ?? ""
          assert.match(rgStarted, new RegExp(`parent ${review}, local_bash, foreground$`))
          const rgCall = /by (\S+),/.exec(rgStarted)?.[1] ?? ""
          assert.include(lines(), `TaskAnswered ${review} ${rgCall} ended`)
          assert.include(lines(), `TaskProgressed ${review} 4800 2 Bash`)
          // A parent nobody saw is named as it is: the book puts the task at the root.
          assert.match(
            lines().find((line) => line.startsWith(`TaskStarted ${flaky} `)) ?? "",
            /parent \S+-unseen/,
          )

          // The preview ends without a word, then the review ends: Claude answers each by itself,
          // one turn at a time, in the order they ended.
          yield* happen(hub, "preview-ends")
          yield* seen("Text: The preview ended.")
          yield* seen("TurnFinished", 2)
          yield* happen(hub, "review-ends")
          yield* seen("Text: The review ended.")
          yield* seen("TurnFinished", 3)
          assert.notInclude(lines().join("\n"), `TaskReported ${preview}`)
          assert.include(lines(), `TaskReported ${review} completed: One error is swallowed.`)
          const after = lines().slice(lines().indexOf("TurnFinished") + 1)
          assert.deepStrictEqual(
            after.filter((line) => /^(Text|TurnFinished|TaskReported)/.test(line)),
            [
              "Text: The preview ended.",
              "TurnFinished",
              `TaskReported ${review} completed: One error is swallowed.`,
              "Text: The review ended.",
              "TurnFinished",
            ],
          )

          // The agent that tries again fails; the tests end in the background.
          yield* happen(hub, "flaky-fails")
          yield* seen(`TaskReported ${flaky} failed: API Error: overloaded`)
          yield* happen(hub, "tests-end")
          yield* seen(`TaskReported ${tests} completed: 214 passed`)
          yield* seen("TasksRunning []")
          assert.strictEqual(lines().filter((line) => line === "TurnFinished").length, 3)

          // The agent's thread and the command's output, kept as Claude Code keeps them.
          const fs = yield* FileSystem.FileSystem
          const kept = JSON.parse(yield* fs.readFileString(`${home}/claude-code.json`)) as {
            readonly sessions: ReadonlyArray<{
              readonly threads?: Record<string, ReadonlyArray<{ readonly _tag: string }>>
              readonly outputs?: Record<string, { readonly text: string; readonly bytes: number }>
            }>
          }
          const [session] = kept.sessions
          assert.deepStrictEqual(
            session?.threads?.[review]?.map((entry) => entry._tag),
            ["UserMessage", "ToolUse", "ToolResult", "AssistantText"],
          )
          assert.deepStrictEqual(session?.outputs?.[rg], { text: "src/queue.ts:42\n", bytes: 16 })
          // A command keeps no thread.
          assert.isUndefined(session?.threads?.[rg])
        }),
      ),
  )

  it.live("sends a command of the foreground to the background through the port, once", () =>
    onClaude([FOREGROUND], () =>
      Effect.gen(function* () {
        const { chat, lines, seen, idOf } = yield* opened({ id: "s2", perTaskStopAffordance: true })
        yield* chat.send("/conversation foreground")
        yield* seen(/^TaskStarted .* sleep 60 /)
        const call =
          /by (\S+),/.exec(lines().find((line) => line.includes(" sleep 60 by ")) ?? "")?.[1] ?? ""
        assert.isTrue(yield* chat.background(call))
        yield* seen("TurnFinished")
        assert.isFalse(yield* chat.background(call))
        assert.include(lines(), `TaskChanged ${idOf("sleep 60")} null true`)
        assert.include(lines(), "Text: Done waiting.")
      }),
    ),
  )

  it.live("stops the tasks of the foreground only with a turn, with perTaskStopAffordance", () =>
    onClaude([FOREGROUND], () =>
      Effect.gen(function* () {
        const { chat, lines, seen, idOf } = yield* opened({ id: "s3", perTaskStopAffordance: true })
        yield* chat.send("/conversation foreground")
        yield* seen(/^TaskStarted .* sleep 60 /)
        yield* chat.interrupt
        yield* seen("TurnFinished")
        assert.include(lines(), `TaskChanged ${idOf("sleep 60")} killed null`)
        // The agent of the background goes on.
        assert.notInclude(lines().join("\n"), `TaskReported ${idOf("Watcher")}`)
        assert.notInclude(lines(), "Text: Done waiting.")
      }),
    ),
  )

  it.live("stops every task with a turn, without perTaskStopAffordance", () =>
    onClaude([FOREGROUND], () =>
      Effect.gen(function* () {
        const { chat, lines, seen, idOf } = yield* opened({ id: "s4" })
        yield* chat.send("/conversation foreground")
        yield* seen(/^TaskStarted .* sleep 60 /)
        yield* chat.interrupt
        yield* seen("TurnFinished")
        yield* seen(`TaskReported ${idOf("Watcher")} stopped: null`)
        assert.include(lines(), `TaskChanged ${idOf("sleep 60")} killed null`)
        yield* seen("TasksRunning []")
      }),
    ),
  )

  it.live("stops what a task started before the task, and says compactions and retries", () =>
    onClaude([NESTED], () =>
      Effect.gen(function* () {
        const { chat, lines, seen, idOf } = yield* opened({ id: "s5", perTaskStopAffordance: true })
        yield* chat.send("/conversation nested")
        yield* seen(/^TaskStarted .* inner /)
        yield* seen("TurnFinished")
        assert.deepStrictEqual(
          lines().filter((line) => /^(Compact|Retrying)/.test(line)),
          [
            "Compacting true",
            "Compacted 162000 → 24000",
            "Compacting false",
            "Retrying 2 of 10 in 5 (529)",
          ],
        )
        const parent = idOf("Parent")
        const child = idOf("child")
        const inner = idOf("inner")
        yield* chat.stopTask(parent)
        yield* seen(`TaskReported ${parent} stopped: null`)
        const ends = lines().filter((line) => /^(TaskReported|TaskChanged)/.test(line))
        assert.deepStrictEqual(ends, [
          `TaskReported ${child} stopped: null`,
          `TaskChanged ${inner} killed null`,
          `TaskReported ${parent} stopped: null`,
        ])
        assert.strictEqual(lines().at(-1), "TasksRunning []")
        // Stopping it again changes nothing; a task it never had is refused.
        yield* chat.stopTask(parent)
        assert.isTrue((yield* Effect.exit(chat.stopTask("unknown")))._tag === "Failure")
      }),
    ),
  )

  it.live("plays work-under-way to its end", () =>
    onClaude([], (hub) =>
      Effect.gen(function* () {
        const { chat, lines, seen, idOf } = yield* opened({ id: "s6", perTaskStopAffordance: true })
        assert.strictEqual(workUnderWay.id, "work-under-way")
        yield* chat.send("/conversation work-under-way")
        // The tests in the foreground, the last task the turn starts.
        yield* seen(/^TaskStarted .* pnpm test by .*foreground$/)
        yield* seen(`TaskRetrying ${idOf("Find flaky tests")} 3 of 10 (529)`)
        yield* happen(hub, "work-checks-end")
        yield* seen(`TaskReported ${idOf("Watch the checks")} completed: The checks passed.`)
        yield* happen(hub, "work-agent-fails")
        yield* seen(`TaskReported ${idOf("Find flaky tests")} failed: API Error: 529 overloaded`)
        yield* happen(hub, "work-tests-end")
        yield* seen("Text: The tests pass: 214 of 214.")
        yield* seen("Text: The checks passed. I merge the last fixup.")
        assert.include(lines(), "Compacted 162000 → 24000")
      }),
    ),
  )

  it.live(
    "plays what the line « Now » is tried on: a request, a watch I stop, a resume, 200 tasks",
    () =>
      onClaude([], (hub) =>
        Effect.gen(function* () {
          const { chat, seen, idOf, asks, answers } = yield* opened({
            id: "s7",
            perTaskStopAffordance: true,
          })
          yield* chat.send("/conversation work-under-way")
          yield* seen(/^TaskStarted .* pnpm test --watch by .*, background$/)
          // The agent that checks the receivers asks, as its own: I allow it.
          yield* happen(hub, WORK_RECEIVERS_ASK)
          const asked = yield* Queue.take(asks)
          assert.deepStrictEqual(asked.input, { command: "pnpm vitest run receivers" })
          yield* Queue.offer(answers, new Allow())
          yield* seen(
            `TaskReported ${idOf("Check the receivers")} completed: The receivers check the signature.`,
          )
          // The tests that watch never end by themselves: I stop them.
          const watching = idOf("pnpm test --watch")
          yield* chat.stopTask(watching)
          yield* seen(new RegExp(`^TaskReported ${watching} stopped`))
          yield* happen(hub, WORK_SENDERS_END)
          yield* seen(
            `TaskReported ${idOf("Find the senders")} completed: One sender, in src/webhooks.ts.`,
          )
          yield* happen(hub, "work-checks-end")
          yield* happen(hub, "work-agent-fails")
          yield* happen(hub, "work-tests-end")
          // Claude resumes by itself once the agent ended.
          yield* seen("Text: The senders are found: one, in src/webhooks.ts. I sign its body.")
          yield* happen(hub, WORK_MANY)
          yield* seen("Text: 200 jobs arrived: I run each of them in the background.")
          yield* seen(/^TaskReported .* completed: Done$/, WORK_MANY_TASKS)
        }),
      ),
  )
})
