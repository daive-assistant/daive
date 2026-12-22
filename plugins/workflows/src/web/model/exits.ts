import { literal, type Text } from "@daive/sdk/contracts"
import { WorkflowsMessages } from "../../messages.ts"
import {
  allSteps,
  type BlockStep,
  isBlock,
  type Step,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { insertAfter, locate, ROOT, removeStep, type Slot, stepsAt, updateStep } from "./edit.ts"

/**
 * The exits of the cards, and what they stand for in the tree: every « + » of the canvas is on an
 * exit or on the line that leaves one, so an exit alone says where a step goes. Pure.
 */

/** The id of the card the workflow starts from: its target, or nothing. */
export const START = "$start"

/** The one exit of a plain step and of the start: what follows it. */
export const NEXT = "next"
/** The last exit of a block: what follows the block, once it is over. */
export const AFTER = "after"

const PART = "part"

/** The exit of the part `index` of a block: a case, Otherwise, a branch, each item or turn. */
export const partExit = (index: number): string => `${PART}${index}`

/** An exit of a card: `$start` for the start. */
export interface ExitOf {
  readonly source: string
  readonly exit: string
}

const text = WorkflowsMessages.text

const named = (words: string, fallback: Text): Text =>
  words.trim() === "" ? fallback : literal(words)

/** The exits of a block's parts, in words. An `If` always shows Otherwise, even still empty. */
export const partsShown = (
  step: BlockStep,
): ReadonlyArray<{ readonly id: string; readonly label: Text }> => {
  const labels = (): ReadonlyArray<Text> => {
    switch (step.kind) {
      case "if":
        return [
          ...step.cases.map((one, index) =>
            named(one.label ?? one.when, text("bench.case", { index: index + 1 })),
          ),
          text("step.otherwise"),
        ]
      case "parallel":
        return step.branches.map((one, index) =>
          named(one.label, text("bench.branch", { index: index + 1 })),
        )
      case "each":
        return [text("exit.item")]
      case "repeat":
        return [text("exit.turn")]
    }
  }
  return labels().map((label, index) => ({ id: partExit(index), label }))
}

/**
 * The exit a step added without one goes on: after the card `from`; with none picked, at the end
 * of the workflow.
 */
export const exitAfter = (document: WorkflowDocument, from: string | null): ExitOf => {
  const source = from === null ? document.steps.at(-1)?.id : from
  const step = allSteps(document.steps).find((one) => one.step.id === source)?.step
  return step === undefined
    ? { source: START, exit: NEXT }
    : { source: step.id, exit: isBlock(step) ? AFTER : NEXT }
}

/** Where a step put on an exit goes: after a step, or first in a list. */
export const placeOf = (
  document: WorkflowDocument,
  { source, exit }: ExitOf,
): { readonly after: string | null; readonly slot: Slot } => {
  if (locate(document, source) === null) return { after: null, slot: ROOT }
  return exit.startsWith(PART)
    ? { after: null, slot: { block: source, part: Number(exit.slice(PART.length)) } }
    : { after: source, slot: ROOT }
}

/** `step` put on an exit, before what it leads to; an `If` gets its Otherwise when it is there. */
export const insertAtExit = (
  document: WorkflowDocument,
  at: ExitOf,
  step: Step,
): WorkflowDocument => {
  const { after, slot } = placeOf(document, at)
  const ready =
    slot.block === null || stepsAt(document, slot) !== null
      ? document
      : updateStep(document, slot.block, (block) =>
          block.kind === "if" && slot.part === block.cases.length
            ? { ...block, otherwise: [] }
            : block,
        )
  const next = insertAfter(ready, after, step, slot)
  return next === ready ? document : next
}

/**
 * The step `id`, with what it holds, moved to an exit; unchanged when the exit is its own, or that
 * of a step it holds.
 */
export const moveToExit = (
  document: WorkflowDocument,
  id: string,
  at: ExitOf,
): WorkflowDocument => {
  const step = allSteps(document.steps).find((one) => one.step.id === id)?.step
  if (step === undefined || allSteps([step]).some((one) => one.step.id === at.source)) {
    return document
  }
  const without = removeStep(document, id)
  const next = insertAtExit(without, at, step)
  return next === without ? document : next
}
