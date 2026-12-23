import {
  Allow,
  DEFAULT_PREFERENCES,
  ME_GRANT,
  type Session,
  type SessionDraft,
  sessionActivityOf,
  sessionStatusLookOf,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Deferred, Effect, Fiber, FileSystem, Layer, Option, Redacted, Stream } from "effect"
import { Home, isolatedUserHome, Redactor } from "../../../src/server/platform/index.ts"
import { DRAFT_EVERY_MS, PauseTiming, SLEEP_TEXTS } from "../../../src/server/sessions/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HANG_CUE,
  HeldSessions,
  pluginClient,
  SCRIPTED_MODEL,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { Greeter } from "../../fixtures/plugins/greeter/src/shared/plugin.ts"
import {
  conversation as conversationOf,
  FIXTURE_PLUGINS,
  first,
  GREETER,
  keyOf,
  movableClock,
  taskLabelled,
  tasksWhen,
} from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

const FOLDER = SESSION_FOLDER

/** Thirty blocks of forty words: 150 drafts in a burst. */
const CHATTY = conversation("chatty", {
  turns: [
    Array.from({ length: 30 }, (_, index) =>
      step.say(Array.from({ length: 40 }, (_, word) => `w${index}-${word}`).join(" ")),
    ),
  ],
})

/** A secret of the vault, which Claude Code quotes in the error that ends its turn. */
const LEAKED = "leaked-secret-5c2e9a71b4d3"
const LEAKY = conversation("leaky", {
  turns: [[step.fail(`Request failed with header Authorization: Bearer ${LEAKED}`)]],
})

/** The session `id` once it waits on a request; that request. */
const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

/** The session `id` once `when` holds of it. */
const sessionWhen = (id: string, when: (session: Session) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && when(one)),
    )
    const found = all.find((one) => one.id === id)
    if (found === undefined) return yield* Effect.die("No such session.")
    return found
  })

/** Says something, runs a command, then says its last words. */
const TALKS = conversation("talks", {
  turns: [
    [
      step.say("I look at the tests."),
      step.tool({ tool: "Bash", input: { command: "npm test\nnpm run lint" }, result: "ok" }),
      step.say("All   green,\nnothing to fix."),
    ],
  ],
})

/** The cue that ends the watch `WATCHES` runs in the background. */
const WATCH_ENDS = "watch-ends"
/** The cue Claude holds on, once it answers by itself the end of that watch. */
const WOKEN = "woken"

/** Watches the checks in the background and ends its turn; once they end, Claude answers by itself. */
const WATCHES = conversation("watches", {
  turns: [
    [
      step.background({
        command: "gh pr checks --watch",
        cue: { name: WATCH_ENDS },
        // biome-ignore lint/suspicious/noThenProperty: the scripted step names what follows it `then`
        then: [
          step.tool({ tool: "Bash", input: { command: "gh pr checks" }, result: "all green" }),
          step.waitCue({ name: WOKEN }),
          step.say("The checks passed."),
        ],
      }),
      step.say("I watch the checks in the background."),
    ],
  ],
})

/** An agent in the background, then a command Claude waits on: a turn to stop under it. */
const REVIEWS = conversation("reviews", {
  turns: [
    [
      step.task({ kind: "agent", label: "Reviewer", steps: [step.waitCue({ name: "never" })] }),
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

const CONVERSATIONS = [CHATTY, LEAKY, TALKS, WATCHES, REVIEWS]

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ conversations: CONVERSATIONS }), { excludeTestServices: true })(
  "sessions over WebSocket",
  (it) => {
    describe("a conversation", () => {
      it.effect("starts with its first message and streams its conversation", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const session = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            title: "Echo",
          })
          assert.strictEqual(session.status, "idle")
          assert.isFalse(session.started)

          yield* client.SendToSession({ id: session.id, text: "hi" })
          assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id: session.id })), [
            "UserMessage: hi",
            "AssistantText: echo: hi",
            "TurnFinished",
          ])

          // Claude Code is given the id Daive drew, as a new session.
          const { opened } = yield* ClaudeCodeCalls
          assert.isFalse(opened.find((one) => one.sessionId === session.id)?.resume)

          const held = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === session.id && one.status === "idle" && one.started),
          )
          const after = held.find((one) => one.id === session.id)
          assert.strictEqual(after?.model, SCRIPTED_MODEL)
          assert.strictEqual(after?.costUsd, 0.01)
        }),
      )

      it.effect("shows Claude's last words and last tool, and never keeps them in the file", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          assert.isNull((yield* sessionWhen(id, () => true)).lastWords)
          yield* client.SendToSession({ id, text: "/conversation talks" })
          const done = yield* sessionWhen(id, (one) => one.started && one.status === "idle")
          assert.strictEqual(done.lastWords, "All green, nothing to fix.")
          assert.deepStrictEqual(done.lastTool, { tool: "Bash", target: "npm test" })

          const home = yield* Home
          const kept = yield* (yield* FileSystem.FileSystem).readFileString(
            `${home.directory}/sessions.json`,
          )
          assert.notInclude(kept, "All green")
          assert.notInclude(kept, "npm test")
        }).pipe(Effect.provide(NodeServices.layer)),
      )

      it.effect("scrubs the error Claude Code ends a turn with before it is kept", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* (yield* Redactor).add(Redacted.make(LEAKED))
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id, text: "/conversation leaky" })
          const ended = yield* client.WatchSession({ id }).pipe(
            Stream.filter(({ event }) => event._tag === "TurnFinished"),
            Stream.runHead,
          )
          const event = ended._tag === "Some" ? ended.value.event : null
          const error = event?._tag === "TurnFinished" ? event.error : null
          assert.include(error ?? "", "Authorization: Bearer")
          assert.notInclude(error ?? "", LEAKED)
        }),
      )

      it.effect("queues a message sent during a turn in Session.queued, for when it ends", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id, text: "hang" })
          yield* client.SendToSession({ id, text: "later" })
          const queued = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === id && one.queued.length === 1),
          )
          const [waiting] = queued.find((one) => one.id === id)?.queued ?? []
          assert.strictEqual(waiting?.text, "later")
          // What the person queued is shown, never kept in sessions.json.
          const home = yield* Home
          const kept = yield* (yield* FileSystem.FileSystem).readFileString(
            `${home.directory}/sessions.json`,
          )
          assert.include(kept, id)
          assert.notInclude(kept, "later")

          // Interrupting ends the turn, and drops what waited for it: Claude never got it.
          yield* client.InterruptSession({ id })
          // Stopped by me: the session says so until my next message, and its end too.
          const stopped = yield* (yield* HeldSessions).get(id)
          assert.strictEqual(stopped.status, "idle")
          assert.isNumber(stopped.stoppedAt)
          const end = yield* client.WatchSession({ id }).pipe(
            Stream.filter(({ event }) => event._tag === "TurnFinished"),
            Stream.runHead,
            Effect.map(Option.getOrThrow),
          )
          assert.isTrue(end.event._tag === "TurnFinished" && end.event.stopped === true)
          yield* client.SendToSession({ id, text: "again" })
          assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id }), 2), [
            "UserMessage: hang",
            "SessionNotice: core.sessions.queueDropped",
            "TurnFinished",
            "UserMessage: again",
            "AssistantText: echo: again",
            "TurnFinished",
          ])
          const after = yield* (yield* HeldSessions).get(id)
          assert.deepStrictEqual(after.queued, [])
          assert.isNull(after.stoppedAt ?? null)
        }).pipe(Effect.provide(NodeServices.layer)),
      )

      it.effect("asks the person what Claude Code leaves to one, and passes their answer", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id, text: "ask rm -rf build" })
          const waiting = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === id && one.status === "waiting"),
          )
          const [request] = waiting.find((one) => one.id === id)?.pending ?? []
          if (request === undefined) return assert.fail("The session asks nothing.")
          assert.strictEqual(request.tool, "Bash")
          assert.deepStrictEqual(request.input, { command: "rm -rf build" })

          yield* client.AnswerPermission({ id, requestId: request.id, decision: new Allow() })
          assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id })), [
            "UserMessage: ask rm -rf build",
            "ToolUse",
            "PermissionAsked",
            "PermissionAnswered",
            "ToolResult: ",
            "AssistantText: Allow",
            "TurnFinished",
          ])
          // Answered: it no longer waits.
          const error = yield* Effect.flip(
            client.AnswerPermission({ id, requestId: request.id, decision: new Allow() }),
          )
          assert.strictEqual(keyOf(error), "core.sessions.notAsked")
        }),
      )
    })

    describe("the slash commands Claude Code reports", () => {
      it.effect("are null until a process told, then its whole list", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const fs = yield* FileSystem.FileSystem
          const home = yield* Home
          const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-repo-" })
          yield* fs.makeDirectory(`${cwd}/.claude/skills/review-pr`, { recursive: true })
          yield* fs.writeFileString(
            `${cwd}/.claude/skills/review-pr/SKILL.md`,
            "---\ndescription: Reviews a PR.\nargument-hint: [pr]\n---\n",
          )
          const mine = `${isolatedUserHome(home.directory)}/.claude/skills/standup`
          yield* fs.makeDirectory(mine, { recursive: true })
          yield* fs.writeFileString(`${mine}/SKILL.md`, "---\ndescription: Mine.\n---\n")

          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd })
          const before = yield* first(client.WatchSessionSlashCommands({ id }), () => true)
          assert.isNull(before)

          yield* client.SendToSession({ id, text: "Hello" })
          const told = yield* first(
            client.WatchSessionSlashCommands({ id }),
            (list) => list !== null,
          )
          assert.deepStrictEqual(told, [
            {
              name: "compact",
              description: "Compacts the conversation.",
              argumentHint: null,
              builtin: true,
            },
            {
              name: "review-pr",
              description: "Reviews a PR.",
              argumentHint: "[pr]",
              builtin: false,
            },
            { name: "standup", description: "Mine.", argumentHint: null, builtin: false },
          ])
          const error = yield* Effect.flip(
            first(client.WatchSessionSlashCommands({ id: "nobody" }), () => true),
          )
          assert.strictEqual(keyOf(error), "core.sessions.unknown")
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      )
    })

    describe("what Claude is writing", () => {
      it.effect("comes apart from the conversation, at most 10 drafts a second", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          const seen: Array<{ readonly draft: SessionDraft | null }> = []
          const watching = yield* Effect.forkChild(
            Stream.runForEach(client.WatchSessionDraft({ id }), (draft) =>
              Effect.sync(() => void seen.push({ draft })),
            ),
          )
          // Nothing is being written yet.
          while (seen.length === 0) yield* Effect.sleep("5 millis")
          assert.isNull(seen[0]?.draft)

          const started = Date.now()
          yield* client.SendToSession({ id, text: "/conversation chatty" })
          const entries = yield* conversationOf(client.WatchSession({ id }))
          yield* Effect.sleep("150 millis")
          // Everything the client received was shown by the server inside this window.
          const window = Date.now() - started
          yield* Fiber.interrupt(watching)

          // The conversation holds whole blocks only.
          assert.strictEqual(entries.filter((one) => one.startsWith("AssistantText")).length, 30)
          const shown = seen.filter(({ draft }) => draft !== null)
          assert.isAtLeast(shown.length, 1)
          // The server shows one at most every `DRAFT_EVERY_MS`, so a run of `window` ms holds at
          // most `1 + ceil(window / DRAFT_EVERY_MS)` of them. The gap between two received drafts is
          // not asserted: it is measured on the client, where a loaded machine bunches or delays
          // arrivals (two drafts 30 ms apart though the server spaced them), and the `at` of a draft
          // is when its content was written, not when the server showed it. The count over the whole
          // run holds whatever the delivery jitter, since a draft is received after it was shown.
          assert.isAtMost(shown.length, 1 + Math.ceil(window / DRAFT_EVERY_MS))
          // A draft is the beginning of a block, and none stays once the turn ended.
          assert.match(shown[0]?.draft?.text ?? "", /^w0-0 /)
          assert.isNull(seen.at(-1)?.draft)
        }),
      )
    })

    describe("its options", () => {
      it.effect("keep the tools of Claude Code it must not use", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            disallowedTools: ["Bash", "Write", "Edit"],
          })
          yield* client.SendToSession({ id, text: "hi" })
          yield* conversationOf(client.WatchSession({ id }))
          const opened = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
          assert.deepStrictEqual(opened?.disallowedTools, ["Bash", "Write", "Edit"])
          // A session opened without any keeps every tool.
          const other = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id: other.id, text: "hi" })
          yield* conversationOf(client.WatchSession({ id: other.id }))
          const plain = (yield* ClaudeCodeCalls).opened.findLast(
            (one) => one.sessionId === other.id,
          )
          assert.isUndefined(plain?.disallowedTools)
        }),
      )

      it.effect("change model, effort and mode for the next turn", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          const changed = yield* client.SetSessionOptions({
            id,
            options: { model: "opus", effort: "high", permissionMode: "plan" },
          })
          assert.strictEqual(changed.model, "opus")
          assert.strictEqual(changed.effort, "high")
          assert.strictEqual(changed.permissionMode, "plan")

          yield* client.SendToSession({ id, text: "hi" })
          yield* conversationOf(client.WatchSession({ id }))
          const opened = (yield* ClaudeCodeCalls).opened.at(-1)
          assert.strictEqual(opened?.model, "opus")
          assert.strictEqual(opened?.effort, "high")
          assert.strictEqual(opened?.permissionMode, "plan")

          // Back to Claude Code's defaults.
          const reset = yield* client.SetSessionOptions({
            id,
            options: { model: null, effort: null },
          })
          assert.isNull(reset.model)
          assert.isNull(reset.effort)
          assert.strictEqual(reset.permissionMode, "plan")
        }),
      )
    })

    describe("its queue", () => {
      it.effect("lets me write a queued message again, or take it out, until Claude gets it", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const hub = yield* Scripted
          const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id, text: "hang" })
          yield* client.SendToSession({ id, text: "first" })
          yield* client.SendToSession({ id, text: "second" })
          const queued = yield* sessionWhen(id, (one) => one.queued.length === 2)
          const [firstOne, secondOne] = queued.queued
          if (firstOne === undefined || secondOne === undefined) return assert.fail("No queue.")

          // Written again, it keeps its place.
          yield* client.EditQueuedMessage({ id, message: firstOne.id, text: "first, again" })
          const edited = yield* sessionWhen(id, (one) => one.queued[0]?.text === "first, again")
          assert.deepStrictEqual(
            edited.queued.map((one) => one.text),
            ["first, again", "second"],
          )
          yield* client.RemoveQueuedMessage({ id, message: secondOne.id })
          yield* sessionWhen(id, (one) => one.queued.length === 1)
          const gone = yield* Effect.flip(client.RemoveQueuedMessage({ id, message: secondOne.id }))
          assert.strictEqual(keyOf(gone), "core.sessions.notQueued")

          // It enters the conversation when Claude gets it.
          while (!hub.waitedFor.includes(HANG_CUE)) yield* Effect.sleep("5 millis")
          yield* hub.happen(HANG_CUE)
          assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id }), 2), [
            "UserMessage: hang",
            "TurnFinished",
            "UserMessage: first, again",
            "AssistantText: echo: first, again",
            "TurnFinished",
          ])
        }),
      )
    })

    describe("closing one", () => {
      it.effect("stops holding it, refused while it works", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const sessions = yield* HeldSessions
          const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
          yield* client.SendToSession({ id, text: "hang" })
          const working = yield* Effect.flip(client.CloseSession({ id, worktree: "keep" }))
          assert.strictEqual(keyOf(working), "core.sessions.closeWhileWorking")
          yield* client.InterruptSession({ id })

          yield* client.CloseSession({ id, worktree: "remove" })
          const gone = yield* Effect.flip(sessions.get(id))
          assert.strictEqual(keyOf(gone), "core.sessions.unknown")
        }),
      )

      it.effect("removes the worktree Daive owns for it, or stays when that is refused", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const sessions = yield* HeldSessions
          const { id } = yield* sessions.create({
            grant: ME_GRANT,
            cwd: FOLDER,
            workspace: "api",
            worktree: { path: FOLDER, branch: "abc-12", owned: true },
          })
          // This home knows no workspace "api": the removal is refused, the session stays, and says why.
          const refused = yield* Effect.flip(client.CloseSession({ id, worktree: "remove" }))
          assert.strictEqual(keyOf(refused), "core.workspaces.unknown")
          assert.strictEqual((yield* sessions.get(id)).id, id)
          // Kept: nothing to remove.
          yield* client.CloseSession({ id, worktree: "keep" })
          assert.strictEqual(keyOf(yield* Effect.flip(sessions.get(id))), "core.sessions.unknown")
        }),
      )

      it.effect(
        "opens no Claude Code in a worktree whose workspace's configuration it cannot read",
        () =>
          Effect.gen(function* () {
            const client = yield* coreClient
            const sessions = yield* HeldSessions
            const worktree = { path: FOLDER, branch: "abc-12", owned: true }
            // This home knows no workspace "api": the branch's own configuration would be all there is.
            const unknown = yield* sessions.create({
              grant: ME_GRANT,
              cwd: FOLDER,
              workspace: "api",
              worktree,
            })
            const refused = yield* Effect.flip(client.SendToSession({ id: unknown.id, text: "hi" }))
            assert.strictEqual(keyOf(refused), "core.workspaces.unknown")
            const none = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER, worktree })
            const alone = yield* Effect.flip(client.SendToSession({ id: none.id, text: "hi" }))
            assert.strictEqual(keyOf(alone), "core.sessions.worktreeWithoutWorkspace")
            const { opened } = yield* ClaudeCodeCalls
            assert.isFalse(
              opened.some((one) => one.sessionId === unknown.id || one.sessionId === none.id),
            )
          }),
      )
    })

    describe("what Claude Code runs in the background", () => {
      it.effect("works while a task runs after its turn, then answers its end by itself", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const hub = yield* Scripted
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            title: "Watches",
          })
          yield* client.SendToSession({ id, text: "/conversation watches" })
          const turn = yield* conversationOf(client.WatchSession({ id }))
          assert.deepStrictEqual(
            turn.map((line) => line.replace(/scripted-\d+/, "<id>")),
            [
              "UserMessage: /conversation watches",
              "ToolUse",
              "ToolResult: Command running in background with ID: <id>.",
              "AssistantText: I watch the checks in the background.",
              "TurnFinished",
            ],
          )

          // Its turn ended, the watch still runs: it works, it is not ready.
          const watching = yield* sessionWhen(id, (one) => one.status !== "running")
          assert.strictEqual(watching.status, "idle")
          assert.strictEqual(sessionActivityOf(watching), "working")
          assert.strictEqual(sessionStatusLookOf(watching), "running")
          assert.strictEqual(watching.background, 1)
          // Closing it would end the watch.
          const closing = yield* Effect.flip(client.CloseSession({ id, worktree: "keep" }))
          assert.strictEqual(keyOf(closing), "core.sessions.closeWhileWorking")

          // The watch ends: Claude answers by itself, a turn of its own, which works.
          yield* hub.happen(WATCH_ENDS)
          const woken = yield* sessionWhen(id, (one) => one.status === "running")
          assert.strictEqual(woken.background, 0)
          while (!hub.waitedFor.includes(WOKEN)) yield* Effect.sleep("5 millis")
          yield* hub.happen(WOKEN)
          // The line of the watch's report comes first: it is why Claude goes on.
          assert.deepStrictEqual((yield* conversationOf(client.WatchSession({ id }), 2)).slice(5), [
            "TaskEnded",
            "ToolUse",
            "ToolResult: all green",
            "AssistantText: The checks passed.",
            "TurnFinished",
          ])

          // Now it is done.
          const done = yield* sessionWhen(id, (one) => one.status === "idle")
          assert.strictEqual(sessionActivityOf(done), "ready")
        }),
      )
      it.effect("a stopped turn leaves its agent alive", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            title: "Reviews",
          })
          yield* client.SendToSession({ id, text: "/conversation reviews" })
          yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (held) => taskLabelled(held, "Reviewer") !== undefined,
          )
          yield* sessionWhen(id, (one) => one.background === 1)

          // Stop stops the turn, and nothing else.
          yield* client.InterruptSession({ id })
          const turn = yield* conversationOf(client.WatchSession({ id }))
          assert.notInclude(turn, "AssistantText: Done waiting.")
          const idle = yield* sessionWhen(id, (one) => one.status === "idle")
          assert.strictEqual(idle.background, 1)
          assert.isTrue(idle.live)
          const held = yield* tasksWhen(
            client.WatchSessionTasks({ id }),
            (all) => taskLabelled(all, "Reviewer") !== undefined,
          )
          assert.strictEqual(taskLabelled(held, "Reviewer")?.state, "working")
          // Claude Code was told that its tasks outlive a stopped turn.
          const { opened } = yield* ClaudeCodeCalls
          assert.isTrue(opened.find((one) => one.sessionId === id)?.perTaskStopAffordance)
        }),
      )
    })

    describe("what @ completes", () => {
      it.effect("lists its folder, searches its project, and follows ../", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FIXTURE_PLUGINS,
          })

          // `@` alone: the session's folder, folders first.
          const top = yield* client.ListSessionPaths({ id, query: "" })
          assert.deepInclude(top, { path: "greeter", kind: "folder" })
          assert.deepInclude(top, { path: "quiet", kind: "folder" })
          assert.isFalse(top.some((one) => one.path.startsWith(".")))

          // A name: the files git knows here, by name, the best first.
          const found = yield* client.ListSessionPaths({ id, query: "daive-plugin" })
          assert.deepInclude(found, { path: "greeter/daive-plugin.json", kind: "file" })
          assert.isTrue(found.every((one) => one.path.includes("daive-plugin")))

          // A folder typed: listed by the start of a name, relative to the session's folder.
          assert.deepStrictEqual(yield* client.ListSessionPaths({ id, query: "../plugins/gree" }), [
            { path: "../plugins/greeter", kind: "folder" },
          ])
          assert.deepInclude(yield* client.ListSessionPaths({ id, query: "greeter/" }), {
            path: "greeter/daive-plugin.json",
            kind: "file",
          })
          // A folder that cannot be read gives none.
          assert.deepStrictEqual(
            yield* client.ListSessionPaths({ id, query: "nowhere/at/all/" }),
            [],
          )
        }),
      )

      it.effect("refuses a session Daive does not hold", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const error = yield* Effect.flip(client.ListSessionPaths({ id: "nope", query: "" }))
          assert.strictEqual(keyOf(error), "core.sessions.unknown")
        }),
      )
    })

    describe("creating one", () => {
      it.effect("refuses a session in a folder that does not exist", () =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(
            (yield* HeldSessions).create({ grant: ME_GRANT, cwd: "/nowhere/at/all" }),
          )
          assert.strictEqual(keyOf(error), "core.sessions.folderMissing")
        }),
      )

      it.effect("CreateSession takes a workspace, which the Workspaces track resolves", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          // The workspaces stub knows none yet: the RPC refuses, it does not open anything.
          const error = yield* Effect.flip(client.CreateSession({ workspace: "api", title: "x" }))
          assert.strictEqual(keyOf(error), "core.workspaces.unknown")
        }),
      )
    })
  },
)

describe("a request nobody answered", () => {
  it.live("parks after the delay of the sessions' settings", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-park-delay-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      yield* Effect.gen(function* () {
        yield* (yield* Preferences).set({
          sessions: { ...DEFAULT_PREFERENCES.sessions, parkAfterMinutes: 3 },
        })
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: folder,
          title: "Soon",
        })
        const before = Date.now()
        yield* client.SendToSession({ id, text: "ask npm test" })
        const request = yield* waitingOn(id)
        const after = Date.now()
        assert.isAtLeast(request.parksAt ?? 0, before + 3 * 60_000)
        assert.isAtMost(request.parksAt ?? 0, after + 3 * 60_000)
      }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("survives a restart, parked, and answering it resumes the session", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-parked-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      /** A Daive on `home`: built again, a Daive that restarted. */
      const daive = TestApp({ home })

      const [id, asked] = yield* Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: folder,
          title: "Parked",
        })
        yield* client.SendToSession({ id, text: "ask npm test" })
        const request = yield* waitingOn(id)
        assert.isDefined(request.parksAt)
        return [id, request.id] as const
      }).pipe(Effect.provide(daive), Effect.scoped)

      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const sessions = yield* HeldSessions
        const back = yield* sessions.get(id)
        // It waits for me, on the same request, parked: nothing runs.
        assert.strictEqual(back.status, "waiting")
        assert.isFalse(back.live)
        const [request] = back.pending
        assert.strictEqual(request?.id, asked)
        assert.isDefined(request?.parkedAt)

        yield* client.AnswerPermission({ id, requestId: asked, decision: new Allow() })
        assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id })), [
          "UserMessage: ask npm test",
          "ToolUse",
          // Shown again where the conversation stops, then answered.
          "PermissionAsked",
          "PermissionAnswered",
          "UserMessage: continue",
          // Claude asks the same call again, and gets my answer without asking me.
          "ToolUse",
          "ToolResult: ",
          "AssistantText: Allow",
          "TurnFinished",
        ])
        assert.isTrue((yield* ClaudeCodeCalls).opened.at(-1)?.resume)
        const after = yield* sessions.get(id)
        assert.deepStrictEqual(after.pending, [])
        assert.strictEqual(after.status, "idle")
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

/** Calls Greeter's tool, then says what it answered. */
const GREETS = conversation("greets", {
  turns: [[step.callDaive(Greeter.tools.greet, { name: "Ada" }), step.say("Done.")]],
})

/** Claude reaches for Claude Code's own wake-ups, then lists them. */
const WAKES_NATIVELY = conversation("wakes-natively", {
  turns: [
    [
      step.tool({
        tool: "CronCreate",
        input: { cron: "*/5 * * * *", prompt: "check the deploy", durable: true },
        result: "Scheduled job-1.",
      }),
      step.tool({ tool: "ScheduleWakeup", input: { delaySeconds: 300 }, result: "Scheduled." }),
      step.tool({ tool: "CronList", input: {}, result: "No jobs." }),
      step.say("Done."),
    ],
  ],
})

/** A subagent calls Greeter's tool, then Claude calls it too. */
const SUBAGENT_GREETS = conversation("subagent-greets", {
  turns: [
    [
      step.task({
        kind: "agent",
        label: "Greeter",
        background: false,
        steps: [step.callDaive(Greeter.tools.greet, { name: "Bob" })],
        end: { state: "done", summary: "Greeted." },
      }),
      step.callDaive(Greeter.tools.greet, { name: "Ada" }),
      step.say("Done."),
    ],
  ],
})

/** The sessions' settings with `permissionMode`, the rest as Daive ships it. */
const defaultModeIs = (permissionMode: Session["permissionMode"]) =>
  Effect.flatMap(coreClient, (client) =>
    client.SetPreferences({
      patch: { sessions: { ...DEFAULT_PREFERENCES.sessions, permissionMode } },
    }),
  )

// Greeter, the core's test plugin, opens sessions of its own.
layer(TestApp({ plugins: [GREETER], conversations: [GREETS, SUBAGENT_GREETS, WAKES_NATIVELY] }), {
  excludeTestServices: true,
})("a session and the plugins", (it) => {
  it.effect("gets a plugin's tool and its rules, and its call reaches the plugin", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
      yield* client.SendToSession({ id, text: "/conversation greets" })
      const said = yield* conversationOf(client.WatchSession({ id }))
      assert.deepStrictEqual(said, [
        "UserMessage: /conversation greets",
        "ToolUse",
        'ToolResult: "Hello, Ada (#1)"',
        "AssistantText: Done.",
        "TurnFinished",
      ])
      const opened = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
      // Greeter's, and the core's of a session I opened myself.
      assert.deepStrictEqual(opened?.tools.map((tool) => tool.name).toSorted(), [
        "core_find_actions",
        "core_launch",
        "core_list_events",
        "core_list_secrets",
        "core_read_with_secret",
        "core_record_event",
        "core_runs",
        "core_sleep_until",
        "core_stop_run",
        "core_write_with_secret",
        "greeter_greet",
      ])
      // Read again as each process opens: the folder of the current greeting.
      assert.isTrue(
        (opened?.disallowedTools ?? []).some(
          (rule) => rule.startsWith("Edit(/") && rule.endsWith("/Hello/**)"),
        ),
      )
    }),
  )

  it.effect("refuses Claude Code's own wake-ups where the session may sleep, and says why", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const sessions = yield* HeldSessions
      const results = (id: string) =>
        Effect.gen(function* () {
          yield* client.SendToSession({ id, text: "/conversation wakes-natively" })
          const said = yield* conversationOf(client.WatchSession({ id }))
          return said.filter((line) => line.startsWith("ToolResult"))
        })
      const sleeper = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
      assert.deepStrictEqual(yield* results(sleeper.id), [
        `ToolResult: ${SLEEP_TEXTS.redirected}`,
        `ToolResult: ${SLEEP_TEXTS.redirected}`,
        "ToolResult: No jobs.",
      ])
      const opened = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === sleeper.id)
      assert.deepStrictEqual(opened?.redirects, [
        { tools: ["ScheduleWakeup", "CronCreate"], reason: SLEEP_TEXTS.redirected },
      ])

      // A session that may not sleep has nothing better: its calls go through.
      const awake = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER, canSleep: false })
      assert.deepStrictEqual(yield* results(awake.id), [
        "ToolResult: Scheduled job-1.",
        "ToolResult: Scheduled.",
        "ToolResult: No jobs.",
      ])
      const plain = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === awake.id)
      assert.isUndefined(plain?.redirects)
    }),
  )

  it.effect(
    "answers a subagent's call of a plugin's tool in its thread, and Claude's own after it",
    () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation subagent-greets" })
        const entries = yield* client.WatchSession({ id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
        )
        // The subagent's call is answered in its thread, never in the conversation: what Daive
        // kept of it went with its answer, and Claude's own call carries only its own.
        const greeted = [...entries].flatMap(({ event }) =>
          event._tag === "ToolResult" && event.text.includes("Hello") ? [event] : [],
        )
        assert.deepStrictEqual(
          greeted.map((result) => result.text.startsWith('"Hello, Ada (#')),
          [true],
        )
        assert.isDefined(greeted[0]?.details)
      }),
  )

  it.effect("starts in my default mode when a plugin gives none, and in the one it gives", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const greeter = yield* pluginClient(Greeter)
      const sessions = yield* HeldSessions
      yield* defaultModeIs("auto")

      const id = yield* greeter.OpenSession({ cwd: FOLDER })
      const opened = yield* sessions.get(id)
      assert.strictEqual(opened.origin?.plugin, "greeter")
      assert.strictEqual(opened.permissionMode, "auto")
      // Claude Code starts in it.
      yield* client.SendToSession({ id, text: "hi" })
      yield* conversationOf(client.WatchSession({ id }))
      const started = (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
      assert.strictEqual(started?.permissionMode, "auto")

      // A mode the plugin asks for is kept.
      const kept = yield* greeter.OpenSession({ cwd: FOLDER, permissionMode: "default" })
      assert.strictEqual((yield* sessions.get(kept)).permissionMode, "default")
    }),
  )

  it.effect("resumes a past session in my default mode as it is now", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const sessions = yield* HeldSessions
      yield* defaultModeIs("auto")
      const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
      assert.strictEqual((yield* sessions.get(id)).permissionMode, "auto")
      yield* client.SendToSession({ id, text: "hi" })
      yield* conversationOf(client.WatchSession({ id }))
      yield* client.RemoveSession({ id })

      yield* defaultModeIs("acceptEdits")
      const resumed = yield* client.ResumeSession({ id })
      assert.strictEqual(resumed.permissionMode, "acceptEdits")
    }),
  )
})

describe("the Claude Code tools a session may use", () => {
  it.live("are passed as the session names them, and read back the same after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-builtin-tools-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      /** A Daive on `home`: built again, a Daive that restarted. */
      const daive = TestApp({ home })
      /** What the process of the session `id` was last opened with, once a turn of it ended. */
      const openedFor = (id: string) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.SendToSession({ id, text: "hi" })
          yield* conversationOf(client.WatchSession({ id }))
          return (yield* ClaudeCodeCalls).opened.findLast((one) => one.sessionId === id)
        })

      const ids = yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const none = yield* sessions.create({ grant: ME_GRANT, cwd: folder, builtinTools: [] })
        const some = yield* sessions.create({
          grant: ME_GRANT,
          cwd: folder,
          builtinTools: ["Read", "Grep"],
        })
        const all = yield* sessions.create({ grant: ME_GRANT, cwd: folder })
        assert.deepStrictEqual((yield* openedFor(none.id))?.builtinTools, [])
        assert.deepStrictEqual((yield* openedFor(some.id))?.builtinTools, ["Read", "Grep"])
        assert.notProperty(yield* openedFor(all.id), "builtinTools")
        return { none: none.id, some: some.id, all: all.id }
      }).pipe(Effect.provide(daive), Effect.scoped)

      yield* Effect.gen(function* () {
        const none = yield* openedFor(ids.none)
        assert.isTrue(none?.resume)
        assert.deepStrictEqual(none?.builtinTools, [])
        assert.deepStrictEqual((yield* openedFor(ids.some))?.builtinTools, ["Read", "Grep"])
        assert.notProperty(yield* openedFor(ids.all), "builtinTools")
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

const HOUR = 3_600_000
/** The time of the app below: the limits reset when a test moves it (`limitResets`). */
const time = movableClock()
const limitResets = time.move(HOUR)

/** Refused for want of quota, the limit resets in an hour: then it goes on. */
const REFUSED_ONCE = conversation("refusedOnce", {
  turns: [[step.say("working"), step.quota(HOUR)], [step.say("all done")]],
})
/** Refused again and again, each time the limit resets in an hour. */
const REFUSED_ALWAYS = conversation("refusedAlways", {
  turns: [[step.quota(HOUR)], [step.quota(HOUR)], [step.quota(HOUR)], [step.quota(HOUR)]],
})
/** Refused, and stopped before the limit resets. */
const REFUSED_LONG = conversation("refusedLong", {
  turns: [[step.say("hm"), step.quota(HOUR)]],
})
/** Refused with no time to go on: the limit already reset. */
const REFUSED_NO_TIME = conversation("refusedNoTime", { turns: [[step.quota(0)]] })

/** The paused turns are looked at every 20 ms, and resume the moment the limit resets. */
const QUICK_PAUSES = Layer.succeed(PauseTiming, {
  every: "20 millis",
  margin: 0,
  atMost: 3,
  afterStart: 0,
})

layer(
  Layer.provide(
    TestApp({ conversations: [REFUSED_ONCE, REFUSED_ALWAYS, REFUSED_LONG, REFUSED_NO_TIME] }),
    Layer.merge(QUICK_PAUSES, time.layer),
  ),
  { excludeTestServices: true },
)("a turn Claude Code refused for want of quota", (it) => {
  /** A session playing `id`, its first message sent. */
  const refusedBy = (id: string) =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const session = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: FOLDER,
        title: id,
      })
      yield* client.SendToSession({ id: session.id, text: `/conversation ${id}` })
      return session.id
    })

  it.effect(
    "waits for the reset instead of failing, closes its process, and goes on by itself",
    () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const id = yield* refusedBy("refusedOnce")
        const paused = yield* sessionWhen(id, (one) => (one.pause ?? null) !== null)
        // Not failed, not ended: it works still, and says until when.
        assert.strictEqual(paused.status, "running")
        assert.strictEqual(sessionStatusLookOf(paused), "paused")
        assert.strictEqual(paused.pause?.window, "session")
        assert.strictEqual(paused.pause?.refusals, 1)
        assert.isAbove(paused.pause?.until ?? 0, paused.pause?.since ?? Number.POSITIVE_INFINITY)
        // Its process is closed, and its place with it.
        assert.isFalse(paused.live)

        yield* limitResets
        // Then it resumes by itself, and the turn ends once: one TurnFinished in the conversation.
        const lines = yield* conversationOf(client.WatchSession({ id }))
        assert.deepStrictEqual(lines, [
          "UserMessage: /conversation refusedOnce",
          "AssistantText: working",
          "SessionNotice: core.sessions.quotaPaused",
          "SessionNotice: core.sessions.quotaResumed",
          "UserMessage: continue",
          "AssistantText: all done",
          "TurnFinished",
        ])
        const done = yield* sessionWhen(id, (one) => one.status === "idle")
        assert.isNull(done.pause ?? null)
      }),
  )

  it.effect('keeps the messages that wait, and sends the first one in place of "continue"', () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const id = yield* refusedBy("refusedOnce")
      yield* sessionWhen(id, (one) => (one.pause ?? null) !== null)
      yield* client.SendToSession({ id, text: "rename the column instead" })
      yield* client.SendToSession({ id, text: "then say so" })
      const held = yield* sessionWhen(id, (one) => one.queued.length === 2)
      // Waiting, as during a turn: the refusal sent none of them on.
      assert.strictEqual(sessionStatusLookOf(held), "paused")

      yield* limitResets
      const lines = yield* conversationOf(client.WatchSession({ id }))
      assert.deepStrictEqual(lines.slice(3), [
        "SessionNotice: core.sessions.quotaResumed",
        "UserMessage: rename the column instead",
        "AssistantText: all done",
        "TurnFinished",
      ])
      // The second one goes after it, as after any turn.
      const after = yield* sessionWhen(
        id,
        (one) => one.status === "idle" && one.queued.length === 0,
      )
      assert.isNull(after.pause ?? null)
    }),
  )

  it.effect("ends as stopped when I stop it, its messages dropped, and starts nothing", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const { opened } = yield* ClaudeCodeCalls
      const id = yield* refusedBy("refusedLong")
      yield* sessionWhen(id, (one) => (one.pause ?? null) !== null)
      yield* client.SendToSession({ id, text: "never mind" })
      const before = opened.filter((one) => one.sessionId === id).length

      yield* client.InterruptSession({ id })
      const stopped = yield* sessionWhen(id, (one) => one.status === "idle")
      assert.isNull(stopped.pause ?? null)
      assert.deepStrictEqual(stopped.queued, [])
      assert.isNotNull(stopped.stoppedAt ?? null)
      assert.strictEqual(sessionStatusLookOf(stopped), "stopped")
      const lines = yield* conversationOf(client.WatchSession({ id }))
      assert.deepStrictEqual(lines.slice(-3), [
        "SessionNotice: core.sessions.quotaPaused",
        "SessionNotice: core.sessions.queueDropped",
        "TurnFinished",
      ])
      assert.strictEqual(opened.filter((one) => one.sessionId === id).length, before)
    }),
  )

  it.effect("sends nothing when I stop it while its process opens again", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const hub = yield* Scripted
      const id = yield* refusedBy("refusedOnce")
      yield* sessionWhen(id, (one) => (one.pause ?? null) !== null)
      const before = hub.opened.filter((one) => one.sessionId === id).length
      const latch = yield* Deferred.make<void>()
      hub.holdOpen = latch
      yield* Effect.gen(function* () {
        yield* limitResets
        // The pass that resumes it starts opening a process, held there.
        while (hub.opened.filter((one) => one.sessionId === id).length === before) {
          yield* Effect.sleep("5 millis")
        }
        yield* client.InterruptSession({ id })
        yield* Deferred.succeed(latch, undefined)
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            hub.holdOpen = null
          }),
        ),
      )

      const stopped = yield* sessionWhen(
        id,
        (one) => one.status === "idle" && !one.live && (one.stoppedAt ?? null) !== null,
      )
      assert.isNull(stopped.pause ?? null)
      assert.strictEqual(sessionStatusLookOf(stopped), "stopped")
      // Long enough for a "continue" that would have left.
      yield* Effect.sleep("100 millis")
      const lines = yield* conversationOf(client.WatchSession({ id }))
      assert.notInclude(lines, "UserMessage: continue")
      assert.notInclude(lines, "SessionNotice: core.sessions.quotaResumed")
      assert.isFalse((yield* sessionWhen(id, () => true)).live)
    }),
  )

  it.effect("fails as before when nobody can say until when the limit resets", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const id = yield* refusedBy("refusedNoTime")
      const failed = yield* sessionWhen(id, (one) => one.status === "failed")
      assert.isNull(failed.pause ?? null)
      // Claude Code's own words, then Daive's sentence.
      const lines = yield* conversationOf(client.WatchSession({ id }))
      assert.deepStrictEqual(lines, ["UserMessage: /conversation refusedNoTime", "TurnFinished"])
      const entries = yield* client.WatchSession({ id }).pipe(Stream.take(3), Stream.runCollect)
      const notice = [...entries][2]?.event
      assert.strictEqual(notice?._tag, "SessionNotice")
      assert.strictEqual(
        notice?._tag === "SessionNotice" ? keyOf(notice.text) : null,
        "core.sessions.quotaUnknownReset",
      )
    }),
  )

  it.effect("fails after three tries in a row that the limit refused again", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const id = yield* refusedBy("refusedAlways")
      for (const refusals of [1, 2, 3]) {
        yield* sessionWhen(id, (one) => one.pause?.refusals === refusals)
        yield* limitResets
      }
      const failed = yield* sessionWhen(id, (one) => one.status === "failed")
      assert.isNull(failed.pause ?? null)
      const entries = yield* client.WatchSession({ id }).pipe(
        Stream.takeUntil(
          ({ event }) =>
            event._tag === "SessionNotice" && keyOf(event.text) === "core.sessions.quotaGaveUp",
        ),
        Stream.runCollect,
      )
      const kinds = [...entries].map(({ event }) =>
        event._tag === "SessionNotice" ? (keyOf(event.text) ?? "") : event._tag,
      )
      assert.deepStrictEqual(
        kinds.filter((kind) => kind !== "UserMessage"),
        [
          "core.sessions.quotaPaused",
          "core.sessions.quotaResumed",
          "core.sessions.quotaStillRefused",
          "core.sessions.quotaResumed",
          "core.sessions.quotaStillRefused",
          "core.sessions.quotaResumed",
          "TurnFinished",
          "core.sessions.quotaGaveUp",
        ],
      )
    }),
  )
})

describe("a turn whose Claude Code process is still opening", () => {
  /**
   * A session told `text` by `HeldSessions`, as a run's body does, its process held as it opens;
   * `then` gets the fiber that sent it, and what lets the process open.
   */
  const opening = <A, E, R>(
    text: string,
    then: (
      id: string,
      sender: Fiber.Fiber<unknown, unknown>,
      open: Effect.Effect<void>,
    ) => Effect.Effect<A, E, R>,
  ) =>
    Effect.gen(function* () {
      const hub = yield* Scripted
      const sessions = yield* HeldSessions
      const latch = yield* Deferred.make<void>()
      hub.holdOpen = latch
      const { id } = yield* sessions.create({ cwd: FOLDER, grant: ME_GRANT })
      const sender = yield* Effect.forkChild(sessions.send(id, text))
      while (!hub.opened.some((one) => one.sessionId === id)) yield* Effect.sleep("5 millis")
      hub.holdOpen = null
      return yield* then(id, sender, Effect.asVoid(Deferred.succeed(latch, undefined)))
    }).pipe(Effect.provide(TestApp()), Effect.scoped, Effect.provide(NodeServices.layer))

  it.live("stops when I ask, and my next message is answered", () =>
    opening(HANG_CUE, (id, _sender, open) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const stopping = yield* Effect.forkChild(client.InterruptSession({ id }))
        yield* Effect.sleep("50 millis")
        yield* open
        yield* Fiber.join(stopping)
        const stopped = yield* sessionWhen(id, (one) => one.status === "idle")
        assert.isNumber(stopped.stoppedAt)
        yield* client.SendToSession({ id, text: "again" })
        // Claude read the first message, as the conversation shows, and answers the second alone.
        assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id }), 2), [
          `UserMessage: ${HANG_CUE}`,
          "TurnFinished",
          "UserMessage: again",
          "AssistantText: echo: again",
          "TurnFinished",
        ])
        assert.lengthOf(
          (yield* Scripted).opened.filter((one) => one.sessionId === id),
          1,
        )
      }),
    ),
  )

  it.live("goes on when who sent the message is gone", () =>
    opening("hello", (id, sender, open) =>
      Effect.gen(function* () {
        // As a run paused, or a page closed, while its message leaves.
        yield* Fiber.interrupt(sender)
        yield* open
        const client = yield* coreClient
        assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id })), [
          "UserMessage: hello",
          "AssistantText: echo: hello",
          "TurnFinished",
        ])
      }),
    ),
  )
})
