import {
  ME_GRANT,
  type Notification,
  type QueuedMessage,
  type SendWhenRequest,
  type Session,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Clock, Effect, FileSystem } from "effect"
import {
  coreClient,
  HANG_CUE,
  HeldSessions,
  pluginClient,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { conversation, FIXTURE_PLUGINS, first, keyOf, TALLY } from "../../helpers.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

const HOUR = 3_600_000

/** "Send when a tick is added", or at `deadline`, then `atDeadline`. */
const onTick = (deadline: number, atDeadline: "send" | "ask" = "ask"): SendWhenRequest => ({
  until: { name: "tally.tick.added", entity: null, where: "" },
  about: null,
  deadline,
  atDeadline,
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

/** The message of the session `id` that waits for something, once there is one. */
const waitingMessage = (id: string) =>
  Effect.gen(function* () {
    const session = yield* sessionWhen(id, (one) => one.queued.some((it) => it.when !== undefined))
    const found = session.queued.find((it) => it.when !== undefined)
    if (found === undefined) return yield* Effect.die("Nothing waits.")
    return found as QueuedMessage
  })

/** What the session `id` was told and answered, once `turns` turns ended. */
const toldOf = (id: string, turns: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const lines = yield* conversation(client.WatchSession({ id }), turns)
    return lines.filter((line) => line.startsWith("UserMessage") || line.startsWith("Assistant"))
  })

/** Waits until the scripted Claude waits on `cue`. */
const waitingOn = (cue: string) =>
  Effect.gen(function* () {
    const hub = yield* Scripted
    while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("5 millis")
  })

const newSession = Effect.flatMap(HeldSessions, (sessions) =>
  sessions.create({ grant: ME_GRANT, cwd: FOLDER }),
)

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ plugins: [TALLY] }), { excludeTestServices: true })(
  "a message sent when something happens",
  (it) => {
    it.effect("waits, then leaves as my message once its event comes", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* newSession
        yield* client.SendToSession({ id, text: "hello" })
        yield* sessionWhen(id, (one) => one.status === "idle" && one.started)
        const now = yield* Clock.currentTimeMillis
        yield* client.SendToSession({ id, text: "merge main", when: onTick(now + HOUR) })
        const waiting = yield* waitingMessage(id)
        assert.strictEqual(waiting.when?.expired, false)
        assert.strictEqual(waiting.when?.until?.name, "tally.tick.added")
        // Nothing leaves by itself.
        yield* Effect.sleep("100 millis")
        assert.strictEqual((yield* (yield* HeldSessions).get(id)).queued.length, 1)

        yield* (yield* pluginClient(Tally)).Record({
          name: "tick.added",
          id: 3,
          data: { parity: "odd" },
        })
        const told = yield* toldOf(id, 2)
        assert.deepStrictEqual(told.slice(-2), [
          "UserMessage: merge main",
          "AssistantText: echo: merge main",
        ])
        const after = yield* sessionWhen(id, (one) => one.status === "idle" && one.started)
        assert.deepStrictEqual(after.queued, [])
      }),
    )

    it.effect("at its deadline, leaves or waits for me, as I said", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const sessions = yield* HeldSessions
        const now = yield* Clock.currentTimeMillis
        const onTime = { _tag: "Deadline", lateMs: 0, why: "onTime" } as const

        // "then Send anyway": it leaves at its deadline.
        const sent = yield* newSession
        yield* client.SendToSession({
          id: sent.id,
          text: "anyway",
          when: onTick(now + HOUR, "send"),
        })
        const anyway = yield* waitingMessage(sent.id)
        yield* sessions.release(sent.id, anyway.id, onTime)
        assert.deepStrictEqual(yield* toldOf(sent.id, 1), [
          "UserMessage: anyway",
          "AssistantText: echo: anyway",
        ])

        // "then Ask me": it stays, expired, and tells me.
        const asked = yield* newSession
        yield* client.SendToSession({ id: asked.id, text: "maybe", when: onTick(now + HOUR) })
        const maybe = yield* waitingMessage(asked.id)
        yield* sessions.release(asked.id, maybe.id, onTime)
        const expired = yield* sessionWhen(asked.id, (one) =>
          one.queued.some((it) => it.when?.expired === true),
        )
        assert.isFalse(expired.started)
        const notice = yield* first(
          client.WatchNotifications(),
          (all: ReadonlyArray<Notification>) =>
            all.some((one) => one.href === `/sessions/${asked.id}`),
        )
        const told = notice.find((one) => one.href === `/sessions/${asked.id}`)
        assert.strictEqual(told?.kind, "session.overslept")
        assert.strictEqual(
          told?.body != null && "key" in told.body ? told.body.key : null,
          "core.sessions.messageExpired",
        )
        // Its event coming now changes nothing: it waits for me.
        yield* sessions.release(asked.id, maybe.id, {
          _tag: "Event",
          id: "e",
          name: "tally.tick.added",
          at: now,
          facts: {},
        })
        yield* Effect.sleep("100 millis")
        assert.isFalse((yield* sessions.get(asked.id)).started)
        // Send now: it leaves.
        yield* client.SendQueuedNow({ id: asked.id, message: maybe.id })
        assert.deepStrictEqual(yield* toldOf(asked.id, 1), [
          "UserMessage: maybe",
          "AssistantText: echo: maybe",
        ])

        // More than a day late, "Send anyway" waits for me too.
        const late = yield* newSession
        yield* client.SendToSession({ id: late.id, text: "late", when: onTick(now + HOUR, "send") })
        const old = yield* waitingMessage(late.id)
        yield* sessions.release(late.id, old.id, {
          _tag: "Deadline",
          lateMs: 25 * HOUR,
          why: "off",
        })
        yield* sessionWhen(late.id, (one) => one.queued.some((it) => it.when?.expired === true))
      }),
    )

    it.effect("my messages leave without it, and Stop does not drop it", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* newSession
        const now = yield* Clock.currentTimeMillis
        yield* client.SendToSession({ id, text: "later", when: onTick(now + HOUR) })
        yield* client.SendToSession({ id, text: "hang" })
        yield* waitingOn(HANG_CUE)
        yield* client.SendToSession({ id, text: "first" })
        yield* sessionWhen(id, (one) => one.queued.length === 2)
        yield* client.InterruptSession({ id })
        const stopped = yield* sessionWhen(id, (one) => one.status === "idle")
        assert.deepStrictEqual(
          stopped.queued.map((one) => one.text),
          ["later"],
        )
        // My message goes, and it still waits.
        yield* client.SendToSession({ id, text: "again" })
        yield* sessionWhen(id, (one) => one.status === "idle" && one.queued.length === 1)
        assert.strictEqual((yield* sessions(id)).queued[0]?.text, "later")
        // Edit and Remove reach it.
        const later = yield* waitingMessage(id)
        yield* client.EditQueuedMessage({ id, message: later.id, text: "later, edited" })
        const edited = yield* waitingMessage(id)
        assert.strictEqual(edited.text, "later, edited")
        assert.strictEqual(edited.when?.until?.name, "tally.tick.added")
        yield* client.RemoveQueuedMessage({ id, message: later.id })
        yield* sessionWhen(id, (one) => one.queued.length === 0)
      }),
    )

    it.effect("refuses a deadline past or more than 7 days ahead", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* newSession
        const now = yield* Clock.currentTimeMillis
        for (const deadline of [now - 1, now + 8 * 24 * HOUR]) {
          const refused = yield* Effect.flip(
            client.SendToSession({ id, text: "never", when: onTick(deadline) }),
          )
          assert.strictEqual(keyOf(refused), "core.sessions.sendWhenDeadline")
        }
      }),
    )
  },
)

const sessions = (id: string) => Effect.flatMap(HeldSessions, (held) => held.get(id))

describe("a message sent when something happens, across a restart", () => {
  it.live("waits again for its event, not for my word", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-send-when-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      const daive = TestApp({ home, plugins: [TALLY] })
      const id = yield* Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: folder })
        yield* client.SendToSession({ id, text: "hello" })
        yield* sessionWhen(id, (one) => one.status === "idle" && one.started)
        const now = yield* Clock.currentTimeMillis
        yield* client.SendToSession({ id, text: "back from a restart", when: onTick(now + HOUR) })
        yield* waitingMessage(id)
        return id
      }).pipe(Effect.provide(daive), Effect.scoped)

      yield* Effect.gen(function* () {
        const back = yield* waitingMessage(id)
        assert.strictEqual(back.text, "back from a restart")
        assert.isFalse((yield* sessions(id)).queueKept ?? false)
        yield* (yield* pluginClient(Tally)).Record({
          name: "tick.added",
          id: 4,
          data: { parity: "even" },
        })
        yield* first(
          (yield* coreClient).WatchSession({ id }),
          ({ event }) =>
            event._tag === "AssistantText" && event.text === "echo: back from a restart",
        )
        const after = yield* sessionWhen(id, (one) => one.status === "idle")
        assert.deepStrictEqual(after.queued, [])
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
