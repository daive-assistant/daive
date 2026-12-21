/**
 * What the loop's Claude reads, in English: the instructions of its session, the first message of
 * a session and the messages of the rounds after it, and the result it declares at the end of each
 * round. Pure. Daive writes it all: Claude's own notes come back to it only as its notes, read as
 * data, and what the check printed is always fenced.
 */
import {
  fenceUntrusted,
  type OutputSpec,
  type SessionResultSpec,
  type Trust,
} from "@daive/sdk/contracts"
import { LoopsMessages } from "../../messages.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import { type LoopPlan, type LoopRun, type Measure, notebookOf } from "../../shared/loop.ts"
import { untilText } from "../../shared/until.ts"

/** Added to the end of the session's system prompt. */
export const INSTRUCTIONS = [
  "You work in a loop run by Daive. Each message is one round: do one useful step toward the goal, then end your turn.",
  "Daive measures the result itself after each round: never claim the goal is reached, and never change the check to make it pass.",
  "To run the check yourself, call loops_check; do not run it in Bash. Other commands may wait for the person.",
  "To wait for something outside, call core_sleep_until and end your turn: the round ends there.",
  `To stop and get the person, end with outcome "blocked" and say why. Commit only if the goal asks for it.`,
].join("\n")

/** What a new tack adds to its first message. */
export const NEW_TACK = `The last ${LOOP_LIMITS.newTackAfter} rounds did not help. Do not try the same idea again: say what they all assumed, then take another way.`

const t = LoopsMessages.text

/** What Claude declares at the end of each round: no verdict, only its own words. */
export const ROUND_OUTPUTS: ReadonlyArray<OutputSpec> = [
  {
    name: "did",
    type: "string",
    label: t("out.did"),
    description: "What this round did, in one line of at most 200 characters.",
    required: true,
  },
  {
    name: "learned",
    type: "text",
    label: t("out.learned"),
    description: "What the next round must know and could not guess. Empty if nothing.",
    required: false,
  },
  {
    name: "outcome",
    type: { choice: ["progress", "nothing", "blocked"] },
    label: t("out.outcome"),
    description:
      "progress: this round moved toward the goal; nothing: nothing new; blocked: you cannot go on without the person.",
    required: true,
  },
]

/** The declared result of a round's session. */
export const ROUND_RESULT: SessionResultSpec = { verdict: false, outputs: ROUND_OUTPUTS }

/** What a round's declared result says, read: Claude's words, cut to their bounds. */
export interface RoundWords {
  readonly did: string
  readonly learned: string
  readonly outcome: "progress" | "nothing" | "blocked" | null
}

/** The declared `data` of a round, read; anything that does not fit is left empty. */
export const roundWordsOf = (data: Readonly<Record<string, unknown>> | null): RoundWords => {
  const did = typeof data?.did === "string" ? data.did.trim().slice(0, 200) : ""
  const learned = typeof data?.learned === "string" ? data.learned.trim().slice(0, 1_000) : ""
  const outcome =
    data?.outcome === "progress" || data?.outcome === "nothing" || data?.outcome === "blocked"
      ? data.outcome
      : null
  return { did, learned, outcome }
}

/** The goal as Claude reads it: fenced when it was not written by me. */
export interface Goal {
  readonly text: string
  readonly trust: Trust
}

/** How many rounds the loop may take now: its input and what `Go on` added. */
export const roundsOf = (plan: LoopPlan, loop: LoopRun): number => plan.rounds + loop.more.rounds

/** A value as the until's words say it: `3 failed`. */
export const namedValue = (plan: LoopPlan, value: number): string =>
  plan.until === null ? String(value) : plan.until.words.replace("#", String(value)).trim()

/** What the check said, in one line, after round `n`. */
export const checkLine = (plan: LoopPlan, measure: Measure): string => {
  const command = `The check \`${plan.check ?? ""}\``
  if (measure.why === "refused") return `${command} was not run: the person said no.`
  if (measure.why === "timedOut") {
    return `${command} did not finish in ${LOOP_LIMITS.checkSeconds / 60} minutes.`
  }
  if (measure.why === "notStarted") return `${command} did not start.`
  if (plan.until === null) {
    return `${command} says now: exit ${measure.exit}; it is done when it exits 0.`
  }
  const said =
    measure.value === null
      ? `no number matched “${plan.until.words}”`
      : namedValue(plan, measure.value)
  return `${command} says now (exit ${measure.exit}): ${said}; the goal is ${untilText(plan.until)}.`
}

/** The last measure and what the check printed then, fenced: what a round's message ends with. */
const measured = (
  plan: LoopPlan,
  measure: Measure | null,
  tail: string | null,
): ReadonlyArray<string> => {
  if (plan.check === null || measure === null) return []
  const parts = [checkLine(plan, measure)]
  if (tail !== null && tail.trim() !== "") parts.push(fenceUntrusted(tail, "team"))
  return [parts.join("\n")]
}

/**
 * The first message of a session: the round and the goal, a new tack's order when it is one, the
 * notebook Daive keeps (the measure, my words, Claude's notes as data), then what the check says now.
 */
export const firstMessage = (input: {
  readonly plan: LoopPlan
  readonly goal: Goal
  readonly loop: LoopRun
  readonly n: number
  readonly newTack: boolean
  readonly measure: Measure | null
  readonly tail: string | null
}): string => {
  const { plan, loop, n } = input
  const head = `${input.newTack ? "New tack. " : ""}Round ${n} of ${roundsOf(plan, loop)}. Goal:\n${fenceUntrusted(input.goal.text, input.goal.trust)}`
  const notebook = notebookOf(loop, plan)
  return [
    head,
    ...(input.newTack ? [NEW_TACK] : []),
    ...(notebook === "" ? [] : [notebook]),
    ...measured(plan, input.measure, input.tail),
  ].join("\n\n")
}

/** The message of a round in the session that did the last one: its number, then the measure. */
export const nextMessage = (input: {
  readonly plan: LoopPlan
  readonly loop: LoopRun
  readonly n: number
  readonly measure: Measure | null
  readonly tail: string | null
}): string => {
  const { plan, loop, n } = input
  const head =
    plan.check === null
      ? `Round ${n} of ${roundsOf(plan, loop)}. Take the next useful step toward the goal.`
      : `Round ${n} of ${roundsOf(plan, loop)}.`
  return [head, ...measured(plan, input.measure, input.tail)].join("\n\n")
}
