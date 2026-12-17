import {
  type Effort,
  jsonIn,
  type SessionEntry,
  schemaProblems,
  type Text,
  valueProblems,
} from "@daive/sdk/contracts"
import { type RunScope, type RunSessionSpec, Sessions } from "@daive/sdk/server"
import { Context, Duration, Effect, Layer, Stream } from "effect"
import { ASK_LIMITS } from "../../shared/script.ts"
import { askSecondsOf, type English, englishReader } from "../domain/calls.ts"

/** What a script asks Claude (`ask` of `daive:core`). */
export interface Ask {
  readonly prompt: string
  readonly model?: string | undefined
  readonly effort?: Effort | undefined
  /** A JSON Schema: the answer is JSON that fits it. */
  readonly schema?: unknown
  /** Seconds; 5 to 900, 120 without one. */
  readonly timeout?: number | undefined
}

/**
 * Claude Code's own tools, all refused: the session of an `ask` only answers. (It is isolated and
 * given none of Daive's tools either; this closes the built-in ones.)
 */
export const BUILTIN_TOOLS: ReadonlyArray<string> = [
  "Agent",
  "AskUserQuestion",
  "Bash",
  "BashOutput",
  "Edit",
  "EnterPlanMode",
  "ExitPlanMode",
  "Glob",
  "Grep",
  "KillShell",
  "ListMcpResources",
  "MultiEdit",
  "Monitor",
  "NotebookEdit",
  "NotebookRead",
  "Read",
  "ReadMcpResource",
  "Skill",
  "SlashCommand",
  "Task",
  "TodoWrite",
  "ToolSearch",
  "WebFetch",
  "WebSearch",
  "Write",
]

/** The system prompt added to a session that answers a script's question (English: Claude reads it). */
export const askInstructions = (schema: unknown): string =>
  [
    "A script asks you one question through Daive. You have no tools and nobody to ask back: answer from what the message gives you.",
    schema === undefined
      ? "Reply with the answer alone, in plain text: no preamble, no sign-off, no question for the person."
      : `Reply with one JSON value that fits this JSON Schema, and nothing else: no prose, no code fence.\n\nJSON Schema:\n${JSON.stringify(schema)}`,
  ].join("\n\n")

/** What Claude is told when its JSON is wrong. */
export const correctionOf = (problems: ReadonlyArray<string>): string =>
  `Your reply does not fit the schema: ${problems.slice(0, 8).join("; ")}. Reply again with only the corrected JSON value.`

/**
 * The session of one question of the script `script`: isolated (none of my Claude Code settings),
 * no tool of Daive nor of Claude Code, three turns, my default mode. The run, who is behind it and
 * what it read are the core's to set (`RunScope.openSession`): a script cannot ask for more.
 */
export const askSessionOf = (script: string, ask: Ask): RunSessionSpec => ({
  title: `${script} · ask`,
  ...(ask.model === undefined ? {} : { model: ask.model }),
  ...(ask.effort === undefined ? {} : { effort: ask.effort }),
  maxTurns: ASK_LIMITS.maxTurns,
  permissionMode: "default",
  instructions: askInstructions(ask.schema),
  tools: [],
  daiveTools: [],
  disallowedTools: [...BUILTIN_TOOLS],
  isolated: true,
})

/** How a question ended: Claude's answer (its text, or the JSON value it gave), or why not. */
type Asked =
  | { readonly _tag: "Answered"; readonly value: unknown }
  | { readonly _tag: "Failed"; readonly message: string }

const failedWith = (message: string): Asked => ({ _tag: "Failed", message })

/**
 * The questions scripts ask Claude (`ask` of `daive:core`). One question is one session opened for
 * the script's run (`RunScope.openSession`), so that it is linked to the run and bounded by the
 * core as every session of a run is. The call is held until Claude answered or the time ran out;
 * a JSON answer is checked against the schema, and Claude is told what is wrong twice before the
 * ask fails. A session that answered is removed; one that failed stays, to be looked at.
 */
export class Asks extends Context.Service<
  Asks,
  {
    /**
     * Asks Claude `ask` for the script `script`, in the run of `scope`: its text, or with a schema
     * the JSON value it gave. Fails with an English sentence the script's author reads.
     */
    readonly ask: (scope: RunScope, script: string, ask: Ask) => Effect.Effect<unknown, string>
  }
>()("@daive/plugin-scripts/Asks") {
  static readonly layer = Layer.effect(
    Asks,
    Effect.gen(function* () {
      const sessions = yield* Sessions
      const english: English = englishReader()

      /** What an answer of Claude decides: the ask ended, or Claude is told what is wrong. */
      const judge = (question: Ask, text: string, corrections: number): Asked | string => {
        if (text === "") return failedWith("Claude gave an empty answer.")
        if (question.schema === undefined) return { _tag: "Answered", value: text }
        const value = jsonIn(text)
        const problems =
          value === undefined ? ["it is not JSON"] : valueProblems(question.schema, value)
        if (problems.length === 0) return { _tag: "Answered", value }
        if (corrections >= ASK_LIMITS.corrections) {
          return failedWith(
            `Claude's JSON does not fit the schema after ${ASK_LIMITS.corrections} corrections: ${problems.slice(0, 5).join("; ")}.`,
          )
        }
        return correctionOf(problems)
      }

      /**
       * The question and its corrections, in the session `session`, which this ask opened: its
       * conversation is followed from its first entry, one answer per turn that ended.
       */
      const converse = (session: string, question: Ask) =>
        Effect.gen(function* () {
          yield* sessions.send(session, question.prompt)
          let answer = ""
          let corrections = 0
          let asked: Asked | null = null
          yield* sessions.watch(session).pipe(
            Stream.runForEachWhile((entry: SessionEntry) =>
              Effect.gen(function* () {
                const event = entry.event
                if (event._tag === "AssistantText") answer += event.text
                if (event._tag !== "TurnFinished") return true
                const text = answer.trim()
                answer = ""
                if (event.error !== null) {
                  asked = failedWith(`Claude failed: ${event.error}`)
                  return false
                }
                const judged = judge(question, text, corrections)
                if (typeof judged !== "string") {
                  asked = judged
                  return false
                }
                corrections += 1
                yield* sessions.send(session, judged)
                return true
              }),
            ),
          )
          return asked ?? failedWith("The conversation ended before Claude answered.")
        })

      const ask = Effect.fn("scripts.Asks.ask")(function* (
        scope: RunScope,
        script: string,
        question: Ask,
      ) {
        if (question.prompt.trim() === "") return yield* Effect.fail("ask needs a question.")
        const problems = question.schema === undefined ? [] : schemaProblems(question.schema)
        if (problems.length > 0) return yield* Effect.fail(problems.join(" "))
        const seconds = askSecondsOf(question.timeout)
        yield* Effect.annotateCurrentSpan({ "ask.json": question.schema !== undefined })

        const refusedAs = (refused: { readonly message: Text }) =>
          `Daive could not ask Claude: ${english.englishOf(refused.message)}`
        const session = yield* scope
          .openSession(askSessionOf(script, question))
          .pipe(Effect.mapError(refusedAs))
        const asked: Asked = yield* converse(session.id, question).pipe(
          Effect.timeoutOption(Duration.seconds(seconds)),
          Effect.map((done) =>
            done._tag === "Some"
              ? done.value
              : failedWith(`Claude gave no answer in ${seconds} s.`),
          ),
          Effect.catch((refused) => Effect.succeed(failedWith(refusedAs(refused)))),
          // The script stopped while Claude answered: its turn ends with it.
          Effect.onInterrupt(() => Effect.ignore(sessions.interrupt(session.id))),
        )
        if (asked._tag === "Failed") {
          // A session still at work when its question ended (the time ran out) is stopped, and
          // kept: its conversation says what went wrong.
          yield* Effect.ignore(sessions.interrupt(session.id))
          return yield* Effect.fail(asked.message)
        }
        yield* Effect.ignore(sessions.remove(session.id))
        return asked.value
      })

      return Asks.of({ ask })
    }),
  )
}
