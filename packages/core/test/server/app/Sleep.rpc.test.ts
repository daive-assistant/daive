import { literal, ME_GRANT, type Session, type SessionEntry } from "@daive/sdk/contracts"
import { conversation, coreTools, step } from "@daive/sdk/sandbox"
import { assert, layer } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { Preferences } from "../../../src/server/settings/index.ts"
import {
  ClaudeCodeCalls,
  coreClient,
  HeldSessions,
  pluginClient,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { eventually, FIXTURE_PLUGINS, first, keyOf, TALLY } from "../../helpers.ts"
import { facadeOf } from "./pluginFacade.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

/** Sleeps until a tick is added, half an hour at most; then, woken, it reads its message. */
const ON_TICK = conversation("sleepsOnTick", {
  turns: [
    [
      step.callDaive(coreTools.sleepUntil, {
        minutes: 30,
        event: "tally.tick.added",
        note: "look at the new tick",
      }),
      step.say("I sleep until a tick is added."),
    ],
    [step.say("Awake.")],
  ],
})

/** Sleeps for ten minutes, on nothing but its deadline; then, woken, it waits a little. */
const ON_DEADLINE = conversation("sleepsOnDeadline", {
  turns: [
    [
      step.callDaive(coreTools.sleepUntil, { minutes: 10, note: "check the build" }),
      step.say("Asleep."),
    ],
    [step.wait(20), step.say("Awake.")],
    [step.say("Again.")],
  ],
})

/** Waits for `recorded`, then would sleep on a tick that was added meanwhile, in its turn. */
const TOO_LATE = conversation("sleepsTooLate", {
  turns: [
    [
      step.waitCue({ name: "recorded" }),
      step.callDaive(coreTools.sleepUntil, {
        minutes: 30,
        event: "tally.tick.added",
        note: "",
      }),
      step.say("It happened already."),
    ],
  ],
})

/** Calls the tool with what Daive cannot follow. */
const UNKNOWN_EVENT = conversation("sleepsOnNothing", {
  turns: [
    [
      step.callDaive(coreTools.sleepUntil, {
        minutes: 10,
        event: "tally.tick.vanished",
        note: "",
      }),
      step.say("It refused."),
    ],
  ],
})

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

const asleep = (one: Session) => one.sleep?.state === "asleep" && !one.live && one.status === "idle"
const awake = (turns: number) => (one: Session) =>
  (one.sleep ?? null) === null && one.status === "idle" && one.started && turns > 0

/** A new session that played its first turn of `name` and fell asleep. */
const sleeping = (name: string, more: Partial<{ permissionMode: "acceptEdits" }> = {}) =>
  Effect.gen(function* () {
    const session = yield* (yield* HeldSessions).create({
      grant: ME_GRANT,
      cwd: FOLDER,
      title: name,
      ...more,
    })
    yield* (yield* coreClient).SendToSession({ id: session.id, text: `/conversation ${name}` })
    return yield* sessionWhen(session.id, asleep)
  })

/** Every entry of the conversation `id` up to the end of its `turns`-th turn. */
const entries = (id: string, turns: number) =>
  Effect.flatMap(coreClient, (client) => {
    let finished = 0
    return client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
      Stream.runCollect,
      Effect.map((all): ReadonlyArray<SessionEntry> => [...all]),
    )
  })

const userTexts = (all: ReadonlyArray<SessionEntry>) =>
  all.flatMap(({ event }) => (event._tag === "UserMessage" ? [event.text] : []))

/** Whether the wake-up of `all` was said to open in my default mode, right after its message. */
const saidLowered = (all: ReadonlyArray<SessionEntry>) =>
  all.some(
    ({ event }, at) =>
      event._tag === "SessionNotice" &&
      "key" in event.text &&
      event.text.key === "core.sessions.wokeInDefaultMode" &&
      all[at - 1]?.event._tag === "UserMessage",
  )

layer(
  TestApp({ plugins: [TALLY], conversations: [ON_TICK, ON_DEADLINE, UNKNOWN_EVENT, TOO_LATE] }),
  {
    excludeTestServices: true,
  },
)("Claude's sleep", (it) => {
  it.effect("falls asleep at the end of its turn, its process closed, and wakes on its event", () =>
    Effect.gen(function* () {
      const fell = yield* sleeping("sleepsOnTick")
      assert.strictEqual(fell.live, false)
      assert.strictEqual(fell.sleep?.until?.name, "tally.tick.added")
      // A row shows the sleep, never Claude's note.
      assert.notInclude(JSON.stringify(fell), "look at the new tick")
      const tally = yield* pluginClient(Tally)
      yield* tally.Record({ name: "tick.added", id: 7, data: { parity: "odd" } })
      yield* sessionWhen(fell.id, awake(2))
      const all = yield* entries(fell.id, 2)
      const finished = all.flatMap(({ event }) => (event._tag === "TurnFinished" ? [event] : []))
      assert.strictEqual(finished[0]?.asleep, true)
      const [, woke] = userTexts(all)
      assert.match(woke ?? "", /^<daive-wake id="s-[0-9a-f]{8}">/)
      assert.include(woke, "Why now: tally.tick.added, 0 minutes after you fell asleep.")
      assert.include(woke, "Your note: look at the new tick")
      const done = yield* (yield* HeldSessions).get(fell.id)
      assert.strictEqual(done.wakesInARow, 1)
    }),
  )

  it.effect("wakes at its deadline, in my default mode at most, and counts its wakes", () =>
    Effect.gen(function* () {
      const fell = yield* sleeping("sleepsOnDeadline", { permissionMode: "acceptEdits" })
      const sleep = fell.sleep
      if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
      yield* (yield* HeldSessions).wake(fell.id, sleep.id, {
        _tag: "Deadline",
        lateMs: 0,
        why: "onTime",
      })
      yield* sessionWhen(fell.id, awake(2))
      const all = yield* entries(fell.id, 2)
      const [, woke] = userTexts(all)
      assert.include(woke, "Why now: the deadline passed (10 minutes).")
      const opened = (yield* ClaudeCodeCalls).opened.filter((one) => one.cwd === FOLDER)
      assert.strictEqual(opened.at(-1)?.permissionMode, "default")
      // Lowered: the conversation says so, for the wake-up's card.
      assert.isTrue(saidLowered(all))
      // My message gives it its own mode back, and the count starts again.
      yield* (yield* coreClient).SendToSession({ id: fell.id, text: "go on" })
      yield* sessionWhen(fell.id, awake(3))
      const after = yield* (yield* HeldSessions).get(fell.id)
      assert.strictEqual(after.wakesInARow, 0)
      assert.strictEqual(after.permissionMode, "acceptEdits")
    }),
  )

  it.effect("my message cancels it, and Claude reads that first", () =>
    Effect.gen(function* () {
      const fell = yield* sleeping("sleepsOnDeadline")
      yield* (yield* coreClient).SendToSession({ id: fell.id, text: "Merge main first" })
      yield* sessionWhen(fell.id, awake(2))
      const all = yield* entries(fell.id, 2)
      const [, mine] = userTexts(all)
      assert.match(mine ?? "", /^<daive-wake id="s-[0-9a-f]{8}" cancelled>/)
      assert.isTrue(mine?.endsWith("</daive-wake>\nMerge main first"))
      assert.isTrue(
        all.some(({ event }) => event._tag === "SleepCancelled" && event.why === "wrote"),
      )
    }),
  )

  it.effect(
    "a plugin's labelled message resets its wakes in a row, like any that is not a wake",
    () =>
      Effect.gen(function* () {
        const held = yield* HeldSessions
        const own = yield* (yield* facadeOf("probe")).create({ cwd: FOLDER, title: "Rounds" })
        yield* own.send("/conversation sleepsOnDeadline")
        const fell = yield* sessionWhen(own.id, asleep)
        const sleep = fell.sleep
        if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
        yield* held.wake(own.id, sleep.id, { _tag: "Deadline", lateMs: 0, why: "onTime" })
        yield* sessionWhen(own.id, awake(2))
        assert.strictEqual((yield* held.get(own.id)).wakesInARow, 1)
        yield* own.send("Round 2 of 20", { label: literal("Round 2") })
        yield* entries(own.id, 3)
        assert.strictEqual((yield* held.get(own.id)).wakesInARow, 0)
      }),
  )

  it.effect("a plugin that stops its own asleep session cancels its sleep, stopped", () =>
    Effect.gen(function* () {
      const own = yield* (yield* facadeOf("probe")).create({ cwd: FOLDER, title: "Rest" })
      yield* own.send("/conversation sleepsOnDeadline")
      yield* sessionWhen(own.id, asleep)
      yield* own.interrupt
      yield* sessionWhen(own.id, (one) => (one.sleep ?? null) === null)
      const all = yield* (yield* coreClient).WatchSession({ id: own.id }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "SleepCancelled"),
        Stream.runCollect,
      )
      const cancelled = [...all].flatMap(({ event }) =>
        event._tag === "SleepCancelled" ? [event.why] : [],
      )
      assert.deepStrictEqual(cancelled, ["stopped"])
      assert.strictEqual((yield* own.summary).status, "idle")
    }),
  )

  it.effect("Stop, × and Wake now", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const stopped = yield* sleeping("sleepsOnDeadline")
      yield* client.InterruptSession({ id: stopped.id })
      const after = yield* sessionWhen(stopped.id, (one) => (one.sleep ?? null) === null)
      assert.strictEqual(after.status, "idle")
      const cancelled = yield* sleeping("sleepsOnDeadline")
      yield* client.CancelSleep({ id: cancelled.id })
      yield* sessionWhen(cancelled.id, (one) => (one.sleep ?? null) === null)
      assert.strictEqual(
        keyOf(yield* Effect.flip(client.CancelSleep({ id: cancelled.id }))),
        "core.sessions.notAsleep",
      )
      const woken = yield* sleeping("sleepsOnDeadline", { permissionMode: "acceptEdits" })
      yield* client.WakeSession({ id: woken.id })
      yield* sessionWhen(woken.id, awake(2))
      const wokenAll = yield* entries(woken.id, 2)
      const [, text] = userTexts(wokenAll)
      assert.include(text, "Why now: the person woke you up.")
      const opened = (yield* ClaudeCodeCalls).opened.filter((one) => one.cwd === FOLDER)
      assert.strictEqual(opened.at(-1)?.permissionMode, "acceptEdits")
      // Its own mode: nothing lowered, nothing said.
      assert.isFalse(saidLowered(wokenAll))
      assert.strictEqual(
        keyOf(yield* Effect.flip(client.WakeSession({ id: woken.id }))),
        "core.sessions.notAsleep",
      )
    }),
  )

  it.effect("closing a sleeping session takes its wake-up with it", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const sessions = yield* HeldSessions
      const fell = yield* sleeping("sleepsOnTick")
      const sleep = fell.sleep
      if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
      const calls = yield* ClaudeCodeCalls
      const before = calls.opened.length
      yield* client.CloseSession({ id: fell.id, worktree: "keep" })
      yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
        all.every((one) => one.id !== fell.id),
      )
      // Its event, then its deadline ringing: neither wakes what is gone.
      yield* (yield* pluginClient(Tally)).Record({ name: "tick.added", id: 9, data: {} })
      yield* sessions.wake(fell.id, sleep.id, { _tag: "Deadline", lateMs: 0, why: "onTime" })
      yield* Effect.sleep("200 millis")
      assert.strictEqual(calls.opened.length, before)
      assert.strictEqual(keyOf(yield* Effect.flip(sessions.get(fell.id))), "core.sessions.unknown")
    }),
  )

  it.effect("an event that happened since its turn began is told at once: it does not sleep", () =>
    Effect.gen(function* () {
      const session = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: FOLDER,
        title: "too late",
      })
      yield* (yield* coreClient).SendToSession({
        id: session.id,
        text: "/conversation sleepsTooLate",
      })
      yield* sessionWhen(session.id, (one) => one.status === "running")
      yield* (yield* pluginClient(Tally)).Record({
        name: "tick.added",
        id: 8,
        data: { parity: "even" },
      })
      // Released once the turn waits for it.
      const hub = yield* Scripted
      yield* eventually(hub.happen("recorded"), (released) => released > 0)
      const all = yield* entries(session.id, 1)
      const result = all.flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))[0]
      assert.strictEqual(result?.isError, false)
      assert.include(result?.text, "It already happened")
      const finished = all.flatMap(({ event }) => (event._tag === "TurnFinished" ? [event] : []))
      assert.isUndefined(finished[0]?.asleep)
      assert.strictEqual((yield* (yield* HeldSessions).get(session.id)).sleep ?? null, null)
    }),
  )

  it.effect("an event nobody declares is refused to Claude, which does not sleep", () =>
    Effect.gen(function* () {
      const session = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: FOLDER,
        title: "nothing",
      })
      yield* (yield* coreClient).SendToSession({
        id: session.id,
        text: "/conversation sleepsOnNothing",
      })
      const all = yield* entries(session.id, 1)
      const result = all.flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))[0]
      assert.strictEqual(result?.isError, true)
      assert.include(result?.text, "tally.tick.vanished")
      assert.include(result?.text, "tally.tick.added")
      const after = yield* (yield* HeldSessions).get(session.id)
      assert.strictEqual(after.sleep ?? null, null)
    }),
  )

  it.effect("the pause of the automations holds a wake, and says so", () =>
    Effect.gen(function* () {
      const preferences = yield* Preferences
      const fell = yield* sleeping("sleepsOnDeadline")
      const sleep = fell.sleep
      if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
      yield* preferences.set({ automations: { paused: true } })
      yield* (yield* HeldSessions).wake(fell.id, sleep.id, {
        _tag: "Deadline",
        lateMs: 0,
        why: "onTime",
      })
      const held = yield* sessionWhen(fell.id, (one) => one.sleep?.held === "paused")
      assert.strictEqual(held.sleep?.state, "due")
      assert.strictEqual(held.live, false)
      yield* preferences.set({ automations: { paused: false } })
      yield* sessionWhen(fell.id, awake(2))
    }),
  )

  it.effect("a day late, it oversleeps and tells me; only I wake it then", () =>
    Effect.gen(function* () {
      const fell = yield* sleeping("sleepsOnDeadline")
      const sleep = fell.sleep
      if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
      const sessions = yield* HeldSessions
      yield* sessions.wake(fell.id, sleep.id, {
        _tag: "Deadline",
        lateMs: 25 * 3_600_000,
        why: "off",
      })
      yield* sessionWhen(fell.id, (one) => one.sleep?.state === "overslept")
      const notices = yield* first((yield* coreClient).WatchNotifications(), (all) =>
        all.some((one) => one.kind === "session.overslept"),
      )
      assert.isTrue(notices.some((one) => one.source === "core"))
      yield* (yield* coreClient).WakeSession({ id: fell.id })
      yield* sessionWhen(fell.id, awake(2))
      const [, text] = userTexts(yield* entries(fell.id, 2))
      assert.include(text, "Daive was not running: this is 25 hours late.")
    }),
  )
})

layer(TestApp({ conversations: [ON_DEADLINE] }), { excludeTestServices: true })(
  "many sleeps due at once",
  (it) => {
    it.effect(
      "two hundred wake up, never more at once than the places but mine",
      () =>
        Effect.gen(function* () {
          // Six at once, as by default: one is left for me.
          assert.strictEqual((yield* (yield* Preferences).get).sessions.atOnce, 6)
          const sessions = yield* HeldSessions
          const client = yield* coreClient
          const ids: Array<string> = []
          for (let i = 0; i < 200; i++) {
            const session = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER, title: `s${i}` })
            yield* client.SendToSession({ id: session.id, text: "/conversation sleepsOnDeadline" })
            ids.push(session.id)
          }
          const all = new Set(ids)
          const ofThem = (list: ReadonlyArray<Session>) => list.filter((one) => all.has(one.id))
          yield* first(
            client.WatchSessions(),
            (list: ReadonlyArray<Session>) => ofThem(list).filter(asleep).length === 200,
          )
          let most = 0
          const watched = yield* client.WatchSessions().pipe(
            Stream.map((list) => ofThem(list)),
            Stream.tap((list) =>
              Effect.sync(() => {
                most = Math.max(most, list.filter((one) => one.status === "running").length)
              }),
            ),
            Stream.takeUntil(
              (list) =>
                list.length === 200 &&
                list.every((one) => (one.sleep ?? null) === null && one.status === "idle"),
            ),
            Stream.runDrain,
            Effect.forkChild,
          )
          // Mine, idle beside them: my message must leave during the wave.
          const mine = yield* sessions.create({ grant: ME_GRANT, cwd: FOLDER, title: "mine" })
          for (const id of ids) {
            const sleep = (yield* sessions.get(id)).sleep
            if (sleep === null || sleep === undefined) return yield* Effect.die("Not asleep.")
            yield* sessions.wake(id, sleep.id, { _tag: "Deadline", lateMs: 0, why: "onTime" })
          }
          yield* first(
            client.WatchSessions(),
            (list: ReadonlyArray<Session>) =>
              ofThem(list).filter((one) => one.status === "running").length === 5,
          )
          // Never `tooManyProcesses`: one place is mine.
          yield* client.SendToSession({ id: mine.id, text: "hello" })
          const answered = yield* first(client.WatchSessions(), (list: ReadonlyArray<Session>) =>
            list.some((one) => one.id === mine.id && one.started && one.status === "idle"),
          )
          assert.isAbove(
            ofThem(answered).filter((one) => (one.sleep ?? null) !== null).length,
            0,
            "my message left before the wave drained",
          )
          yield* Fiber.join(watched)
          assert.strictEqual(most, 5)
          const woke = (yield* sessions.list).filter((one) => all.has(one.id))
          assert.isTrue(woke.every((one) => one.wakesInARow === 1))
        }),
      { timeout: 120_000 },
    )
  },
)
