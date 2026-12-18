import {
  ME_GRANT,
  type Notification,
  type Session,
  sessionStatusLookOf,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { assert, layer } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { conversation as conversationOf, FIXTURE_PLUGINS, first, keyOf } from "../../helpers.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

/** Refused for an hour, then, sent again, it goes on. */
const REFUSED_THEN_FINE = conversation("limitThenFine", {
  turns: [[step.say("working"), step.quota(3_600_000)], [step.say("back")]],
})
/** Refused for an hour, and refused again each of the three times it is sent early. */
const REFUSED_TWICE = conversation("limitTwice", {
  turns: [
    [step.quota(3_600_000)],
    [step.quota(3_600_000)],
    [step.quota(3_600_000)],
    [step.quota(3_600_000)],
    [step.say("back")],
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

const isPausedNow = (one: Session) => (one.pause ?? null) !== null

/** A session playing `name`, its first message sent, once its turn is paused. */
const pausedBy = (name: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const session = yield* (yield* HeldSessions).create({
      grant: ME_GRANT,
      cwd: FOLDER,
      title: name,
    })
    yield* client.SendToSession({ id: session.id, text: `/conversation ${name}` })
    yield* sessionWhen(session.id, (one) => isPausedNow(one) && !one.live)
    return session.id
  })

const quotaNotices = (all: ReadonlyArray<Notification>) =>
  all.filter((one) => one.source === "core" && one.kind === "quota.reached")

const keptWhen = (when: (all: ReadonlyArray<Notification>) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchNotifications(), when))

layer(TestApp({ conversations: [REFUSED_THEN_FINE, REFUSED_TWICE] }), {
  excludeTestServices: true,
})("Claude's usage limit, seen and piloted", (it) => {
  it.effect('"Try now" sends the paused turn at once, and the turn goes on', () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const id = yield* pausedBy("limitThenFine")
      yield* client.RetryPausedTurn({ id })
      const done = yield* sessionWhen(id, (one) => one.status === "idle" && !isPausedNow(one))
      assert.strictEqual(sessionStatusLookOf(done), "idle")
      assert.deepStrictEqual(yield* conversationOf(client.WatchSession({ id })), [
        "UserMessage: /conversation limitThenFine",
        "AssistantText: working",
        "SessionNotice: core.sessions.quotaPaused",
        "SessionNotice: core.sessions.quotaResumed",
        "UserMessage: continue",
        "AssistantText: back",
        "TurnFinished",
      ])
    }),
  )

  it.effect("refuses a turn that does not wait for the limit", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const session = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: FOLDER,
        title: "idle",
      })
      const refused = yield* Effect.flip(client.RetryPausedTurn({ id: session.id }))
      assert.strictEqual(keyOf(refused), "core.sessions.notPaused")
      const unknown = yield* Effect.flip(client.RetryPausedTurn({ id: "nobody" }))
      assert.strictEqual(keyOf(unknown), "core.sessions.unknown")
    }),
  )

  it.effect(
    'three "Try now" refused again by Claude leave the turn paused, its refusals untouched',
    () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const id = yield* pausedBy("limitTwice")
        const before = yield* sessionWhen(id, isPausedNow)
        // What the conversation told so far: it is watched for 50 ms, then left.
        const notices = Effect.map(
          client
            .WatchSession({ id })
            .pipe(Stream.interruptWhen(Effect.sleep("50 millis")), Stream.runCollect),
          (entries) =>
            [...entries].flatMap(({ event }) =>
              event._tag === "SessionNotice" ? [keyOf(event.text)] : [],
            ),
        )
        // As many tries as the refusals that would end the turn after the reset.
        for (let tries = 1; tries <= 3; tries++) {
          yield* client.RetryPausedTurn({ id })
          // The refusal is told, and the turn is still paused for the same reset.
          yield* client.WatchSession({ id }).pipe(
            Stream.filter(
              ({ event }) =>
                event._tag === "SessionNotice" &&
                keyOf(event.text) === "core.sessions.quotaStillRefused",
            ),
            Stream.take(tries),
            Stream.runDrain,
          )
          yield* sessionWhen(id, (one) => isPausedNow(one) && !one.live)
        }
        const after = yield* sessionWhen(id, isPausedNow)
        assert.strictEqual(after.status, "running")
        assert.strictEqual(after.pause?.refusals, 1)
        assert.strictEqual(after.pause?.refusals, before.pause?.refusals)
        assert.strictEqual(sessionStatusLookOf(after), "paused")
        assert.notInclude(yield* notices, "core.sessions.quotaGaveUp")
        // Stopped, so that it does not hold the limit for the next test.
        yield* client.InterruptSession({ id })
        yield* sessionWhen(id, (one) => !isPausedNow(one))
      }),
  )

  it.effect("tells twelve refused sessions in one notification, read once they resume", () =>
    Effect.gen(function* () {
      const client = yield* coreClient
      const ids: Array<string> = []
      for (let i = 0; i < 12; i++) ids.push(yield* pausedBy("limitThenFine"))
      const told = yield* keptWhen((all) => {
        const [notice] = quotaNotices(all)
        return (
          notice !== undefined &&
          keyOf(notice.body ?? undefined) === "core.sessions.quotaReachedBody"
        )
      })
      // The sessions of the other tests may wait too: one notice, whatever their number.
      assert.strictEqual(quotaNotices(told).length, 1)
      const notice = quotaNotices(told)[0]
      assert.strictEqual(notice?.level, "info")
      assert.strictEqual(keyOf(notice?.title), "core.sessions.quotaReachedTitle")
      assert.isNull(notice?.readAt)

      // Every one resumes: the notice is read, still the only one.
      for (const id of ids) yield* client.RetryPausedTurn({ id })
      for (const id of ids) yield* sessionWhen(id, (one) => one.status === "idle")
      const read = yield* keptWhen((all) => quotaNotices(all).every((one) => one.readAt !== null))
      assert.strictEqual(quotaNotices(read).length, 1)
    }),
  )
})
