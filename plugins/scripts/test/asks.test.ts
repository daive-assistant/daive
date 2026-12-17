import {
  AssistantText,
  literal,
  Refused,
  SESSION_DEFAULTS,
  Session,
  SessionEntry,
  type SessionEvent,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Layer, Option, Stream, SubscriptionRef } from "effect"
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

const session = new Session({
  ...SESSION_DEFAULTS,
  id: SESSION,
  title: "triage · ask",
  cwd: "/w/api",
  status: "idle",
  model: null,
  permissionMode: "default",
  origin: null,
  createdAt: 0,
  updatedAt: 0,
  started: false,
  live: false,
  pending: [],
  costUsd: 0,
})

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
    const notUsed = Effect.die("not used by an ask")
    const service = Sessions.of({
      list: Effect.succeed([]),
      changes: Stream.empty,
      get: () => Effect.succeed(session),
      create: () => notUsed,
      relocate: () => notUsed,
      slashCommands: () => Stream.make(null),
      send: (_id, text) =>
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
      watch: () =>
        SubscriptionRef.changes(log).pipe(
          Stream.mapAccum(
            () => 0,
            (seen, all: ReadonlyArray<SessionEntry>) => [all.length, all.slice(seen)] as const,
          ),
        ),
      events: Stream.empty,
      answer: () => notUsed,
      interrupt: (id) => Effect.sync(() => void done.push(`interrupt ${id}`)),
      remove: (id) => Effect.sync(() => void done.push(`remove ${id}`)),
      past: () => notUsed,
      resume: () => notUsed,
      drafts: () => Stream.empty,
      setOptions: () => notUsed,
      editQueued: () => notUsed,
      removeQueued: () => notUsed,
      close: (id) => Effect.sync(() => void done.push(`close ${id}`)),
      result: () => notUsed,
    })
    return { service, sent, done }
  })

/** Asks `question` for the script `triage`, with Claude answering `answers`. */
const asking = (question: Ask, answers: ReadonlyArray<ReadonlyArray<SessionEvent>>) =>
  Effect.gen(function* () {
    const fake = yield* fakeSessions(answers)
    const recorded = recordingScope(runOf("triage"), {
      openSession: () => Effect.succeed(session),
    })
    const exit = yield* Effect.exit(
      Effect.gen(function* () {
        const asks = yield* Asks
        return yield* asks.ask(recorded.scope, "triage", question)
      }).pipe(
        Effect.provide(Asks.layer.pipe(Layer.provide(Layer.succeed(Sessions, fake.service)))),
      ),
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
        }).pipe(
          Effect.provide(Asks.layer.pipe(Layer.provide(Layer.succeed(Sessions, fake.service)))),
        ),
      )
      assert.strictEqual(error, "Daive could not ask Claude: The workspace is gone.")
      assert.deepStrictEqual(fake.done, [])
    }),
  )
})
