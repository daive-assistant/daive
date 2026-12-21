import { coreClient, pluginClient, sandboxClient, textKeyOf, until } from "@daive/sandbox/testing"
import { isEnded, type Session, type SessionEntry } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Exit, Stream } from "effect"
import { CHECK, SLASH_LOOP_GOAL, UNTIL } from "../src/sandbox/index.ts"
import { REDIRECT_SAY } from "../src/server/index.ts"
import { LoopsPlugin } from "../src/shared/index.ts"
import {
  held,
  launch,
  loopUntil,
  onReady,
  roundsOf,
  runUntil,
  shop,
  TESTS_PASS,
  valuesOf,
} from "./fixtures/app.ts"

// The real app, real git and real commands: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

describe("a loop in the sandbox", () => {
  it.live("goes from 14 to 0 through a new tack, without a permission card", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const id = yield* launch(TESTS_PASS)
        const statuses = yield* core.WatchRun({ id }).pipe(
          Stream.map((run) => run.status),
          Stream.takeUntil(isEnded),
          Stream.runCollect,
        )
        const done = yield* runUntil(id, (run) => isEnded(run.status))
        assert.strictEqual(done.status, "succeeded")
        assert.deepStrictEqual(done.outputs.rounds ?? null, 8)
        assert.deepStrictEqual(done.outputs.value ?? null, 0)
        const loop = yield* loopUntil(id, () => true)
        assert.deepStrictEqual(valuesOf(loop), [14, 11, 11, 6, 3, 3, 3, 3, 0])
        assert.deepStrictEqual(
          roundsOf(loop).map((one) => one.mark),
          ["start", "better", "same", "better", "better", "same", "same", "same", "done"],
        )
        // Round 8 is a new tack, in a session of its own; the old one was let go.
        const eighth = roundsOf(loop).at(-1)
        assert.isTrue(eighth?.newTack)
        assert.strictEqual(done.sessions.length, 2)
        assert.notStrictEqual(eighth?.session, roundsOf(loop)[1]?.session)
        // Its usage follows the rounds: eight turns of Claude.
        assert.strictEqual(done.usage?.turns, 8)
        // Nothing asked me: Claude ran the check through Daive, from its tool, every round.
        assert.notInclude(statuses, "waiting")
        const log = (yield* core
          .WatchRunLog({ id, from: 0 })
          .pipe(Stream.interruptWhen(Effect.sleep("1 second")), Stream.runCollect))
          .map((chunk) => chunk.text)
          .join("")
        // Round 0, then each of the 8 rounds twice: Claude's own call of `loops_check`, which runs
        // `scope.check` from its tool's fiber while the body lives, and the round's measure.
        const checks = log.split("\n").filter((line) => line.startsWith("[daive] check check:"))
        assert.strictEqual(checks.length, 1 + 8 * 2)
      }),
    ),
  )

  it.live("waits for me at a bound, and Go on goes on", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const sandbox = yield* sandboxClient
        const loops = yield* pluginClient(LoopsPlugin)
        const id = yield* launch({ ...TESTS_PASS, rounds: 2 })
        const asking = yield* loopUntil(id, (loop) => loop.ask !== null)
        assert.strictEqual(asking.ask?.why, "bound")
        assert.strictEqual(asking.ask?.detail, "rounds")
        assert.deepStrictEqual(valuesOf(asking), [14, 11, 11])
        const waiting = yield* runUntil(id, (run) => run.status === "waiting")
        assert.isTrue(waiting.waits.some((wait) => wait._tag === "Kind" && wait.forMe))
        // `Round now` is not what it waits for.
        const now = yield* Effect.exit(loops.OrderLoop({ run: id, order: "now" }))
        assert.isTrue(Exit.isFailure(now))

        // A message of mine while it waits for me is a conversation: it resets the stall, and the
        // loop still waits for my Go on.
        yield* core.SendToSession({ id: asking.session ?? "", text: "Look at the checkout first." })
        const spoken = yield* loopUntil(id, (loop) => loop.since === 3)
        yield* Effect.sleep("300 millis")
        const still = yield* loopUntil(id, () => true)
        assert.strictEqual(still.ask?.why, "bound")
        assert.strictEqual(roundsOf(still).length, roundsOf(spoken).length)

        yield* loops.OrderLoop({ run: id, order: "goOn" })
        // It rests two minutes after my message, then goes on.
        yield* sandbox.Happen({ cue: "core/clock", args: { by: "3 minutes" } })
        // Twice: the second finds nothing to answer.
        const again = yield* Effect.exit(loops.OrderLoop({ run: id, order: "goOn" }))
        assert.isTrue(Exit.isFailure(again))
        const done = yield* runUntil(id, (run) => isEnded(run.status))
        assert.strictEqual(done.status, "succeeded")
        const loop = yield* loopUntil(id, () => true)
        assert.deepStrictEqual(loop.more.rounds, 10)
        assert.deepStrictEqual(valuesOf(loop).at(-1), 0)

        // Once it ended, an order says so.
        const ended = yield* Effect.flip(loops.OrderLoop({ run: id, order: "goOn" }))
        assert.strictEqual(textKeyOf(ended), "loops.order.ended")
      }),
    ),
  )

  it.live("stays at 3 through a new tack, and waits for me after the 5th round", () =>
    onReady(
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        // Its first session and the one its new tack opens both stay at 3.
        yield* sandbox.PlayConversation({ conversation: "loop-stuck", action: "loop:new" })
        yield* sandbox.PlayConversation({ conversation: "loop-stuck", action: "loop:new" })
        // A check alone: no round is better while it fails.
        const id = yield* launch({ goal: "Make the unit tests pass.", check: CHECK })
        const asking = yield* loopUntil(id, (loop) => loop.ask !== null)
        assert.strictEqual(asking.ask?.why, "stalled")
        const rounds = roundsOf(asking)
        assert.deepStrictEqual(
          rounds.map((one) => one.n),
          [0, 1, 2, 3, 4, 5],
        )
        // The 4th round took another way, in a session of its own; the 5th still in it.
        assert.deepStrictEqual(
          rounds.map((one) => one.newTack),
          [false, false, false, false, true, false],
        )
        assert.notStrictEqual(rounds[4]?.session, rounds[3]?.session)
        assert.strictEqual(rounds[5]?.session, rounds[4]?.session)
        const waiting = yield* runUntil(id, (run) => run.status === "waiting")
        assert.isTrue(waiting.waits.some((wait) => wait._tag === "Kind" && wait.forMe))
        assert.strictEqual(waiting.sessions.length, 2)
        yield* (yield* coreClient).StopRun({ id })
      }),
    ),
  )

  it.live("launched from a conversation that works in its folder, its rounds wait for it", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const sandbox = yield* sandboxClient
        // My conversation in the shop works: its turn holds until `round-ends`.
        yield* sandbox.PlayConversation({ conversation: "loop-held" })
        const mine = yield* core.CreateSession({ workspace: (yield* shop).id })
        yield* core.SendToSession({ id: mine.id, text: "Look at the cart." })
        yield* held
        const id = yield* launch(TESTS_PASS, mine)
        // Not even round 0 is measured while it works beside the loop.
        const beside = yield* loopUntil(id, (loop) => loop.resting?.why === "beside")
        assert.deepStrictEqual(valuesOf(beside), [])
        const waiting = yield* runUntil(id, (run) => run.status === "waiting")
        assert.isTrue(waiting.waits.some((wait) => wait._tag === "Kind" && !wait.forMe))
        assert.isFalse(waiting.waitingForMe)
        assert.strictEqual(waiting.sessions.length, 0)

        // Its turn ends: the loop measures where it starts, then its rounds go on.
        yield* sandbox.Happen({ cue: "loops/round-ends" })
        const going = yield* loopUntil(id, (loop) => roundsOf(loop).length >= 2)
        assert.strictEqual(valuesOf(going)[0], 14)
        assert.notStrictEqual(going.resting?.why, "beside")
        yield* core.StopRun({ id })
      }),
    ),
  )

  it.live("answers a /loop of mine with the loop's sentence, then drafts a loop for my card", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const session = yield* core.CreateSession({ workspace: (yield* shop).id })
        yield* core.SendToSession({ id: session.id, text: "/loop 5m run the tests and fix them" })
        // Claude Code's own wake-up is refused: the core says why, then the plugin says what to call.
        const refused = yield* until(
          core.WatchSession({ id: session.id }).pipe(
            Stream.scan(
              (): ReadonlyArray<SessionEntry> => [],
              (all, one) => [...all, one],
            ),
          ),
          (all) => all.some(({ event }) => event._tag === "ToolResult" && event.isError),
        )
        const call = refused.find(
          ({ event }) => event._tag === "ToolUse" && event.tool === "CronCreate",
        )
        const answer = refused
          .map(({ event }) => event)
          .find((event) => event._tag === "ToolResult" && event.isError)
        assert.isDefined(call)
        assert.include(
          answer?._tag === "ToolResult" ? answer.text : "",
          "This would die with the process.",
        )
        assert.include(answer?._tag === "ToolResult" ? answer.text : "", REDIRECT_SAY)
        assert.include(REDIRECT_SAY, 'action "loop:new"')

        // Then the card of a launch: a loop on the shop, with what Claude drafted.
        const waiting = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
          all.some(
            (one) => one.id === session.id && one.pending.some((it) => it.launch !== undefined),
          ),
        )
        const card = waiting
          .find((one) => one.id === session.id)
          ?.pending.find((it) => it.launch !== undefined)
        assert.strictEqual(card?.launch?.subject.kind, "loop")
        assert.strictEqual(card?.launch?.subject.name, "new")
        assert.deepStrictEqual(card?.launch?.asked.inputs, {
          goal: SLASH_LOOP_GOAL,
          every: 5,
          check: CHECK,
          until: UNTIL,
        })

        // My yes starts it, and its run says where it is on its card.
        const { runs } = yield* core.AnswerLaunch({
          session: session.id,
          card: card?.id ?? "",
          answer: {
            _tag: "Launch",
            requests: card?.launch?.planned.map((one) => one.request) ?? [],
          },
        })
        const id = runs[0]?.id ?? ""
        const started = yield* runUntil(id, (run) => run.now !== null)
        assert.isNotNull(started.now)
        yield* core.StopRun({ id })
      }),
    ),
  )

  it.live(
    "a watch rests 15 minutes after a look that found nothing, and the clock moves it on",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          yield* sandbox.PlayConversation({ conversation: "loop-watch", action: "loop:new" })
          const id = yield* launch({ goal: "Watch the deploy, fix what breaks." })
          const resting = yield* loopUntil(id, (loop) => loop.resting !== null)
          assert.strictEqual(resting.resting?.why, "watch")
          // No check: no round 0, nothing measured.
          assert.deepStrictEqual(valuesOf(resting), [null])
          assert.strictEqual(
            (resting.resting?.until ?? 0) - (roundsOf(resting)[0]?.endedAt ?? 0),
            15 * 60_000,
          )
          yield* sandbox.Happen({ cue: "core/clock", args: { by: "16 minutes" } })
          // Two looks that found nothing fold into one line.
          const folded = yield* loopUntil(
            id,
            (loop) => loop.resting !== null && loop.beats.at(-1)?._tag === "Nothing",
          )
          const last = folded.beats.at(-1)
          assert.deepStrictEqual(last?._tag === "Nothing" ? [last.from, last.to] : null, [1, 2])
          // Four more looks that find nothing: still one line, of six rounds.
          for (const to of [3, 4, 5, 6]) {
            yield* sandbox.Happen({ cue: "core/clock", args: { by: "16 minutes" } })
            yield* loopUntil(id, (loop) => {
              const one = loop.beats.at(-1)
              return loop.resting !== null && one?._tag === "Nothing" && one.to === to
            })
          }
          // The 7th look does something: its own line, after the six folded.
          yield* sandbox.Happen({ cue: "core/clock", args: { by: "16 minutes" } })
          const did = yield* loopUntil(id, (loop) => {
            const one = loop.beats.at(-1)
            return one?._tag === "Round" && one.n === 7 && one.endedAt !== null
          })
          const beats = did.beats.map((beat) =>
            beat._tag === "Nothing" ? `${beat.from}-${beat.to}` : `${beat.n}:${beat.mark}`,
          )
          assert.deepStrictEqual(beats, ["1-6", "7:did"])
          yield* core.StopRun({ id })
        }),
      ),
  )
})
