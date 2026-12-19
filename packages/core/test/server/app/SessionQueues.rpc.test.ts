import { ME_GRANT, type Session } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, FileSystem, Redacted } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { Secrets } from "../../../src/server/settings/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HANG_CUE,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { conversation as conversationOf, FIXTURE_PLUGINS, first, keyOf } from "../../helpers.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

/** The cue on which the first turn of `failsLater` fails. */
const FAIL_NOW = "fail-now"
/** Its first turn fails once told to; the next ones go well. */
const FAILS_LATER = conversation("failsLater", {
  turns: [
    [step.waitCue({ name: FAIL_NOW }), step.fail("The tests broke.")],
    [step.say("Back to work.")],
  ],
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

/** What the session `id` was told, mine only, once `turns` turns ended. */
const toldOf = (id: string, turns: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const lines = yield* conversationOf(client.WatchSession({ id }), turns)
    return lines.filter((line) => line.startsWith("UserMessage") || line.startsWith("Assistant"))
  })

/** Waits until the scripted Claude waits on `cue`. */
const waitingOn = (cue: string) =>
  Effect.gen(function* () {
    const hub = yield* Scripted
    while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("5 millis")
  })

describe("the messages a session queued", () => {
  it.live("survive a restart, and wait for my word before they leave", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-queues-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      /** A Daive on `home`: built again, a Daive that restarted. */
      const daive = TestApp({ home })
      const SECRET = "queued-secret-7f31c0a9"

      const id = yield* Effect.gen(function* () {
        const client = yield* coreClient
        yield* (yield* Secrets).set("core", "queued", Redacted.make(SECRET))
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: folder })
        yield* client.SendToSession({ id, text: "hang" })
        yield* client.SendToSession({ id, text: "first" })
        yield* client.SendToSession({ id, text: `use ${SECRET}` })
        yield* client.SendToSession({ id, text: "second" })
        yield* sessionWhen(id, (one) => one.queued.length === 3)
        // Kept apart from `sessions.json`, the person's alone, without the message that holds a
        // secret of the vault.
        const path = `${(yield* Home).directory}/session-queues.json`
        const written = yield* fs.readFileString(path)
        assert.include(written, "first")
        assert.include(written, "second")
        assert.notInclude(written, SECRET)
        assert.strictEqual(((yield* fs.stat(path)).mode & 0o777).toString(8), "600")
        return id
      }).pipe(Effect.provide(daive), Effect.scoped)

      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const sessions = yield* HeldSessions
        const back = yield* sessions.get(id)
        // The two messages are back, in their order, and wait for my word: nothing leaves.
        assert.deepStrictEqual(
          back.queued.map((one) => one.text),
          ["first", "second"],
        )
        assert.isTrue(back.queueKept)
        assert.isNull(back.awaitsPlace ?? null)
        yield* Effect.sleep("150 millis")
        const still = yield* sessions.get(id)
        assert.strictEqual(still.queued.length, 2)
        assert.isFalse(still.live)
        // No process opened again for it: only the one before the restart.
        assert.isUndefined(
          (yield* ClaudeCodeCalls).opened.find((one) => one.sessionId === id && one.resume),
        )

        // Send all: they leave in their order.
        yield* client.ReleaseQueue({ id, start: false })
        const told = yield* toldOf(id, 2)
        assert.deepStrictEqual(told.slice(-4), [
          "UserMessage: first",
          "AssistantText: echo: first",
          "UserMessage: second",
          "AssistantText: echo: second",
        ])
        const after = yield* sessionWhen(id, (one) => one.status === "idle")
        assert.deepStrictEqual(after.queued, [])
        assert.isFalse(after.queueKept ?? false)
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ conversations: [FAILS_LATER] }), { excludeTestServices: true })(
  "the queue of a session",
  (it) => {
    it.effect("is kept for my word once the turn failed, and a new message lifts it", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation failsLater" })
        yield* client.SendToSession({ id, text: "first" })
        yield* waitingOn(FAIL_NOW)
        yield* hub.happen(FAIL_NOW)
        // The turn failed: what waited stays, and does not leave.
        const kept = yield* sessionWhen(id, (one) => one.status === "failed")
        assert.deepStrictEqual(
          kept.queued.map((one) => one.text),
          ["first"],
        )
        assert.isTrue(kept.queueKept)
        yield* Effect.sleep("100 millis")
        assert.strictEqual((yield* (yield* HeldSessions).get(id)).queued.length, 1)

        // A new message: what was kept goes first, then it.
        yield* client.SendToSession({ id, text: "then this" })
        const told = yield* toldOf(id, 3)
        assert.deepStrictEqual(told.slice(-4), [
          "UserMessage: first",
          "AssistantText: Back to work.",
          "UserMessage: then this",
          "AssistantText: Back to work.",
        ])
      }),
    )

    it.effect("keeps a plugin's message behind what was kept: it is not my word", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const hub = yield* Scripted
        const sessions = yield* HeldSessions
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "/conversation failsLater" })
        yield* client.SendToSession({ id, text: "first" })
        yield* waitingOn(FAIL_NOW)
        yield* hub.happen(FAIL_NOW)
        yield* sessionWhen(id, (one) => one.status === "failed" && one.queueKept === true)

        // A plugin sends to it: its message waits behind mine, and nothing leaves.
        yield* sessions.send(id, "from a plugin", { by: "plugin" })
        const behind = yield* sessionWhen(id, (one) => one.queued.length === 2)
        assert.deepStrictEqual(
          behind.queued.map((one) => one.text),
          ["first", "from a plugin"],
        )
        assert.isTrue(behind.queueKept)
        yield* Effect.sleep("100 millis")
        const still = yield* sessions.get(id)
        assert.strictEqual(still.queued.length, 2)
        assert.strictEqual(still.status, "failed")

        // Send all: mine first, then the plugin's.
        yield* client.ReleaseQueue({ id, start: false })
        const told = yield* toldOf(id, 3)
        assert.deepStrictEqual(told.slice(-4), [
          "UserMessage: first",
          "AssistantText: Back to work.",
          "UserMessage: from a plugin",
          "AssistantText: Back to work.",
        ])
      }),
    )

    it.effect("keeps a message written again at its place, and moves one", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "hang" })
        for (const text of ["a", "b", "c"]) yield* client.SendToSession({ id, text })
        const queued = yield* sessionWhen(id, (one) => one.queued.length === 3)
        const [a, b, c] = queued.queued
        if (a === undefined || b === undefined || c === undefined) return assert.fail("No queue.")

        yield* client.EditQueuedMessage({ id, message: a.id, text: "a, again" })
        const edited = yield* sessionWhen(id, (one) => one.queued[0]?.text === "a, again")
        assert.deepStrictEqual(
          edited.queued.map((one) => one.text),
          ["a, again", "b", "c"],
        )
        yield* client.MoveQueuedMessage({ id, message: c.id, to: { _tag: "First" } })
        yield* client.MoveQueuedMessage({ id, message: a.id, to: { _tag: "After", run: b.id } })
        const moved = yield* sessionWhen(id, (one) => one.queued[0]?.id === c.id)
        assert.deepStrictEqual(
          moved.queued.map((one) => one.text),
          ["c", "b", "a, again"],
        )
        const changed = yield* Effect.flip(
          client.MoveQueuedMessage({ id, message: a.id, to: { _tag: "Before", run: "gone" } }),
        )
        assert.strictEqual(keyOf(changed), "core.sessions.queueChanged")
        yield* client.InterruptSession({ id })
      }),
    )

    it.effect("sends a queued message now: the turn stops, the others stay queued", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: FOLDER })
        yield* client.SendToSession({ id, text: "hang" })
        yield* client.SendToSession({ id, text: "first" })
        yield* client.SendToSession({ id, text: "now" })
        const queued = yield* sessionWhen(id, (one) => one.queued.length === 2)
        const now = queued.queued[1]
        if (now === undefined) return assert.fail("No queue.")
        yield* waitingOn(HANG_CUE)

        yield* client.SendQueuedNow({ id, message: now.id })
        const lines = yield* conversationOf(client.WatchSession({ id }), 3)
        assert.deepStrictEqual(lines, [
          "UserMessage: hang",
          "TurnFinished",
          "UserMessage: now",
          "AssistantText: echo: now",
          "TurnFinished",
          "UserMessage: first",
          "AssistantText: echo: first",
          "TurnFinished",
        ])
        const gone = yield* Effect.flip(client.SendQueuedNow({ id, message: now.id }))
        assert.strictEqual(keyOf(gone), "core.sessions.notQueued")
      }),
    )
  },
)
