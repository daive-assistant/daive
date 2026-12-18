import {
  AssistantText,
  literal,
  Refused,
  SessionEntry,
  type SessionEvent,
  type SessionSummary,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { fakeOwnSession, Sessions } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Fiber, Layer, Option, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import {
  type Ask,
  Asks,
  askInstructions,
  askSessionOf,
  correctionOf,
} from "../src/server/application/Asks.ts"
import { askSecondsOf } from "../src/server/domain/calls.ts"
import { ASK_LIMITS } from "../src/shared/script.ts"
import { recordingScope, runOf } from "./fixtures/fakes.ts"

const SESSION = "session-1"

const says = (text: string, error: string | null = null): ReadonlyArray<SessionEvent> => [
  new AssistantText({ text }),
  new TurnFinished({ error, costUsd: 0, durationMs: 1 }),
]

/**
 * Sessions as an ask reads them: one conversation, replayed on every `watch` then live, and an
 * answer scripted for each message sent (`answers`; none: Claude says nothing more).
 */
const fakeSessions = (answers: ReadonlyArray<ReadonlyArray<SessionEvent>>) =>
  Effect.gen(function* () {
    const log = yield* SubscriptionRef.make<ReadonlyArray<SessionEntry>>([])
    const sent: Array<string> = []
    const done: Array<string> = []
    const own = fakeOwnSession({
      id: SESSION,
      send: (text) =>
        Effect.gen(function* () {
          const answer = answers[sent.length] ?? []
          sent.push(text)
          yield* SubscriptionRef.update(log, (all) => [
            ...all,
            ...[new UserMessage({ text }), ...answer].map(
              (event, index) => new SessionEntry({ seq: all.length + index, at: 0, event }),
            ),
          ])
        }),
      watch: SubscriptionRef.changes(log).pipe(
        Stream.mapAccum(
          () => 0,
          (seen, all: ReadonlyArray<SessionEntry>) => [all.length, all.slice(seen)] as const,
        ),
      ),
      interrupt: Effect.sync(() => void done.push(`interrupt ${SESSION}`)),
      // "keep" stops holding it: the core's `remove`.
      close: (worktree) =>
        Effect.sync(
          () => void done.push(worktree === "keep" ? `remove ${SESSION}` : `close ${SESSION}`),
        ),
    })
    /** Claude says `events` now, unasked: an answer that comes late. */
    const say = (events: ReadonlyArray<SessionEvent>) =>
      SubscriptionRef.update(log, (all) => [
        ...all,
        ...events.map(
          (event, index) => new SessionEntry({ seq: all.length + index, at: 0, event }),
        ),
      ])
    return { own, sent, done, say }
  })

const PAUSE = { window: "session", model: null, since: 0, until: 1, refusals: 1 } as const

/** The sessions as an ask watches them: its own, paused while `paused` says so. */
const sessionsPaused = (paused: SubscriptionRef.SubscriptionRef<boolean>) =>
  Layer.succeed(
    Sessions,
    Sessions.of({
      list: Effect.die("not used"),
      changes: SubscriptionRef.changes(paused).pipe(
        Stream.map((one) => [
          { id: SESSION, pause: one ? PAUSE : null } as unknown as SessionSummary,
        ]),
      ),
      create: () => Effect.die("not used"),
      own: () => Effect.die("not used"),
    }),
  )

/** Never paused. */
const neverPaused = Layer.unwrap(
  Effect.map(SubscriptionRef.make(false), (paused) => sessionsPaused(paused)),
)

/** Asks `question` for the script `triage`, with Claude answering `answers`. */
const asking = (question: Ask, answers: ReadonlyArray<ReadonlyArray<SessionEvent>>) =>
  Effect.gen(function* () {
    const fake = yield* fakeSessions(answers)
    const recorded = recordingScope(runOf("triage"), {
      openSession: () => Effect.succeed(fake.own),
    })
    const exit = yield* Effect.exit(
      Effect.gen(function* () {
        const asks = yield* Asks
        return yield* asks.ask(recorded.scope, "triage", question)
      }).pipe(Effect.provide(Asks.layer.pipe(Layer.provide(neverPaused)))),
    )
    const error = Exit.isFailure(exit) ? Option.getOrNull(Exit.findErrorOption(exit)) : null
    return {
      value: Exit.isSuccess(exit) ? exit.value : undefined,
      error,
      opened: recorded.of("open").map((call) => call.spec),
      ...fake,
    }
  })

const LABELS = { type: "array", items: { type: "string" }, maxItems: 2 } as const

describe("the session of an ask", () => {
  it("is isolated, with no tool of Daive nor of Claude Code, in my default mode", () => {
    const spec = askSessionOf("triage", { prompt: "Which label?", model: "sonnet", effort: "low" })
    assert.deepStrictEqual(spec, {
      title: "triage · ask",
      model: "sonnet",
      effort: "low",
      maxTurns: ASK_LIMITS.maxTurns,
      permissionMode: "default",
      instructions: askInstructions(undefined),
      tools: [],
      daiveTools: [],
      builtinTools: [],
      isolated: true,
    })
    // An allow list of none, never a list of what to refuse, which a new tool would get past.
    assert.notProperty(spec, "disallowedTools")
    assert.strictEqual(ASK_LIMITS.maxTurns, 3)
    // Whatever a script asks, the mode, the tools and the isolation are not its to choose.
    const asked = askSessionOf("triage", {
      prompt: "x",
      ...({
        permissionMode: "auto",
        tools: ["Bash"],
        builtinTools: ["Bash"],
        isolated: false,
      } as object),
    })
    assert.deepStrictEqual(
      [asked.permissionMode, asked.tools, asked.daiveTools, asked.builtinTools, asked.isolated],
      ["default", [], [], [], true],
    )
  })

  it("is told to answer alone, as text or as JSON of the schema", () => {
    assert.include(askInstructions(undefined), "plain text")
    assert.include(askInstructions(LABELS), JSON.stringify(LABELS))
    assert.include(correctionOf(["$: expected an array"]), "$: expected an array")
  })

  it("waits for Claude 5 to 900 seconds, 120 without a timeout", () => {
    assert.strictEqual(askSecondsOf(undefined), 120)
    assert.strictEqual(askSecondsOf(1), 5)
    assert.strictEqual(askSecondsOf(60), 60)
    assert.strictEqual(askSecondsOf(100_000), 900)
    assert.strictEqual(askSecondsOf(Number.NaN), 120)
  })
})

describe("an ask", () => {
  it.live("opens its session through the run, gives Claude's text, and removes the session", () =>
    Effect.gen(function* () {
      const asked = yield* asking({ prompt: "Which label?" }, [says("  bug\n")])
      assert.strictEqual(asked.value, "bug")
      // One session, opened by the run's scope: the core sets its run, its folder and its bounds.
      assert.deepStrictEqual(asked.opened, [askSessionOf("triage", { prompt: "Which label?" })])
      assert.deepStrictEqual(asked.sent, ["Which label?"])
      // Released, never closed with its checkout: the run's folder is not the session's to remove.
      assert.deepStrictEqual(asked.done, [`remove ${SESSION}`])
    }),
  )

  it.live("gives the JSON value when it fits the schema", () =>
    Effect.gen(function* () {
      const asked = yield* asking({ prompt: "Labels?", schema: LABELS }, [
        says('```json\n["bug", "ci"]\n```'),
      ])
      assert.deepStrictEqual(asked.value, ["bug", "ci"])
      assert.strictEqual(asked.sent.length, 1)
      assert.deepStrictEqual(asked.done, [`remove ${SESSION}`])
    }),
  )

  it.live("tells Claude what is wrong with its JSON, and takes the corrected answer", () =>
    Effect.gen(function* () {
      const asked = yield* asking({ prompt: "Labels?", schema: LABELS }, [
        says("I think bug and ci."),
        says('["bug", "ci", "flaky"]'),
        says('["bug", "ci"]'),
      ])
      assert.deepStrictEqual(asked.value, ["bug", "ci"])
      assert.strictEqual(asked.sent.length, 3)
      assert.strictEqual(asked.sent[1], correctionOf(["it is not JSON"]))
      assert.include(asked.sent[2], "Your reply does not fit the schema")
      assert.deepStrictEqual(asked.done, [`remove ${SESSION}`])
    }),
  )

  it.live("fails after two corrections, and keeps the session to be looked at", () =>
    Effect.gen(function* () {
      assert.strictEqual(ASK_LIMITS.corrections, 2)
      const asked = yield* asking({ prompt: "Labels?", schema: LABELS }, [
        says("no"),
        says("still no"),
        says("never"),
        says('["bug"]'),
      ])
      assert.isUndefined(asked.value)
      assert.match(
        asked.error ?? "",
        /^Claude's JSON does not fit the schema after 2 corrections: it is not JSON\.$/,
      )
      // The question and two corrections: never a fourth message.
      assert.strictEqual(asked.sent.length, 3)
      assert.deepStrictEqual(asked.done, [`interrupt ${SESSION}`])
    }),
  )

  it.live("fails with Claude's own failure, and with an empty answer", () =>
    Effect.gen(function* () {
      const failed = yield* asking({ prompt: "Which label?" }, [says("", "overloaded")])
      assert.strictEqual(failed.error, "Claude failed: overloaded")
      assert.deepStrictEqual(failed.done, [`interrupt ${SESSION}`])
      const empty = yield* asking({ prompt: "Which label?" }, [says("  ")])
      assert.strictEqual(empty.error, "Claude gave an empty answer.")
    }),
  )

  it.live("refuses a question without words or a schema that is not one, before any session", () =>
    Effect.gen(function* () {
      const blank = yield* asking({ prompt: "  " }, [])
      assert.strictEqual(blank.error, "ask needs a question.")
      assert.deepStrictEqual(blank.opened, [])
      const wrong = yield* asking({ prompt: "Labels?", schema: "an array of labels" }, [])
      assert.strictEqual(wrong.error, "The schema must be a JSON Schema object.")
      assert.deepStrictEqual([wrong.opened, wrong.sent], [[], []])
      const nowhere = yield* asking({ prompt: "Labels?", schema: { $ref: "https://x.test/s" } }, [])
      assert.include(nowhere.error ?? "", "points nowhere")
      assert.deepStrictEqual(nowhere.opened, [])
    }),
  )

  it.live("says in English why its session could not open", () =>
    Effect.gen(function* () {
      const fake = yield* fakeSessions([])
      const recorded = recordingScope(runOf("triage"), {
        openSession: () => Effect.fail(new Refused({ message: literal("The workspace is gone.") })),
      })
      const error = yield* Effect.flip(
        Effect.gen(function* () {
          const asks = yield* Asks
          return yield* asks.ask(recorded.scope, "triage", { prompt: "Which label?" })
        }).pipe(Effect.provide(Asks.layer.pipe(Layer.provide(neverPaused)))),
      )
      assert.strictEqual(error, "Daive could not ask Claude: The workspace is gone.")
      assert.deepStrictEqual(fake.done, [])
    }),
  )

  describe("paused for Claude's usage limit", () => {
    /** Lets the fibers the clock woke do their part. */
    const settle = Effect.forEach(Array.from({ length: 50 }), () => Effect.yieldNow, {
      discard: true,
    })

    /** An ask of 120 s, forked, whose session pauses when the test says so. */
    const pausable = Effect.gen(function* () {
      const fake = yield* fakeSessions([])
      const paused = yield* SubscriptionRef.make(false)
      const recorded = recordingScope(runOf("triage"), {
        openSession: () => Effect.succeed(fake.own),
      })
      const fiber = yield* Effect.gen(function* () {
        const asks = yield* Asks
        return yield* asks.ask(recorded.scope, "triage", { prompt: "Which label?" })
      }).pipe(
        Effect.provide(Asks.layer.pipe(Layer.provide(sessionsPaused(paused)))),
        Effect.forkChild,
      )
      yield* settle
      const pause = (now: boolean) => Effect.andThen(SubscriptionRef.set(paused, now), settle)
      const wait = (duration: `${number} ${"seconds" | "hours"}`) =>
        Effect.andThen(TestClock.adjust(duration), settle)
      return { fake, fiber, pause, wait }
    })

    it.effect("waits past its 120 s while the turn waits, then answers", () =>
      Effect.gen(function* () {
        const { fake, fiber, pause, wait } = yield* pausable
        yield* wait("60 seconds")
        yield* pause(true)
        yield* wait("3 hours")
        yield* pause(false)
        yield* wait("50 seconds")
        // 110 s of Claude's time: it still waits for the answer.
        assert.isUndefined(fiber.pollUnsafe())
        yield* fake.say(says("bug"))
        assert.strictEqual(yield* Fiber.join(fiber), "bug")
      }),
    )

    it.effect("counts again once the turn goes on, and a day of pause at most", () =>
      Effect.gen(function* () {
        const resumed = yield* pausable
        yield* resumed.wait("60 seconds")
        yield* resumed.pause(true)
        yield* resumed.wait("1 hours")
        yield* resumed.pause(false)
        yield* resumed.wait("61 seconds")
        const late = yield* Effect.flip(Fiber.join(resumed.fiber))
        assert.strictEqual(late, "Claude gave no answer in 120 s.")

        const held = yield* pausable
        yield* held.pause(true)
        yield* held.wait("25 hours")
        const tooLong = yield* Effect.flip(Fiber.join(held.fiber))
        assert.strictEqual(tooLong, "Claude gave no answer in 120 s.")
      }),
    )
  })
})
