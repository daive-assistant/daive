import type { XY } from "@daive/sdk/ui"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import type { Fate } from "../../shared/rpcs.ts"
import { insertAfter, locate, type Slot, stepsAt } from "./edit.ts"

/**
 * What the bench's page reads of its canvas, pure: the part of a block a placeholder card stands
 * for, the card an arrow key goes to, where a card put on a line goes, and the line under the
 * canvas that says what a change runs again.
 */

/** The part of a block an empty block's card stands for (`green$empty`, `which$empty1`). */
export const slotOfPlaceholder = (id: string): Slot | null => {
  const match = /^(.+)\$empty(\d*)$/.exec(id)
  if (match === null) return null
  return { block: match[1] ?? "", part: match[2] === "" ? 0 : Number(match[2]) }
}

export type Direction = "left" | "right" | "up" | "down"

/**
 * The card an arrow key goes to from `from`: the nearest one that way, a card on the same row or
 * column first. The first card (the start) when none is chosen yet; `from` when none is that way.
 */
export const nearestCard = (
  cards: ReadonlyArray<{ readonly id: string; readonly position: XY }>,
  from: string | null,
  direction: Direction,
): string | null => {
  const here = cards.find((one) => one.id === from)
  if (here === undefined) return cards[0]?.id ?? null
  let best: { readonly id: string; readonly score: number } | null = null
  for (const card of cards) {
    if (card.id === here.id) continue
    const dx = card.position.x - here.position.x
    const dy = card.position.y - here.position.y
    const along =
      direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy
    const across = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx)
    if (along <= 0) continue
    // Off its row (or column), a card counts as much farther.
    const score = along + across * 4
    if (best === null || score < best.score) best = { id: card.id, score }
  }
  return best?.id ?? here.id
}

/**
 * `step` put on the line from `source` to `target`: just before `target` in its list (a step, or
 * an empty part's card), else just after `source`. Pure.
 */
export const insertOnLine = (
  document: WorkflowDocument,
  line: { readonly source: string; readonly target: string },
  step: Step,
): WorkflowDocument => {
  const empty = slotOfPlaceholder(line.target)
  if (empty !== null) return insertAfter(document, null, step, empty)
  const at = locate(document, line.target)
  if (at === null) return insertAfter(document, line.source, step)
  const before = (stepsAt(document, at.slot) ?? [])[at.index - 1]
  return before === undefined
    ? insertAfter(document, null, step, at.slot)
    : insertAfter(document, before.id, step)
}

/** What the line under the canvas says of the next try. */
export interface Recap {
  /** The first step that runs because it, or its action, changed; `null`: none. */
  readonly changed: Step | null
  /** How many steps run after it, because it does. */
  readonly after: number
  /** The first step kept; `null`: none. */
  readonly kept: Step | null
  /**
   * A step is kept while one runs again: the files of the folder stay as the last try left them,
   * not as they were before the step that runs again.
   */
  readonly filesStay: boolean
}

/** What the next try does, in a line: what changed, what runs after it, what is kept. Pure. */
export const recapOf = (
  document: WorkflowDocument,
  fates: Readonly<Record<string, Fate>>,
): Recap => {
  const steps = allSteps(document.steps).map(({ step }) => step)
  const changed =
    steps.find((step) => {
      const why = fates[step.id]?.why
      return fates[step.id]?.fate === "runs" && (why === "changed" || why === "actionChanged")
    }) ?? null
  const after = steps.filter((step) => fates[step.id]?.why === "after").length
  const kept = steps.find((step) => fates[step.id]?.fate === "kept") ?? null
  const runs = steps.some((step) => fates[step.id]?.fate === "runs")
  return { changed, after, kept, filesStay: kept !== null && runs }
}

/**
 * The key of the step `id` in a try's journal: under an `each`, its first item's (`[0]`), under a
 * `repeat`, its first turn's (`[1]`), what a try of the bench runs first. `null`: no such step.
 */
export const keyOfStep = (document: WorkflowDocument, id: string): string | null => {
  const placed = allSteps(document.steps).find(({ step }) => step.id === id)
  if (placed === undefined) return null
  const prefix = placed.within
    .map((block) =>
      block.kind === "each" ? `${block.id}[0].` : block.kind === "repeat" ? `${block.id}[1].` : "",
    )
    .join("")
  return `${prefix}${id}`
}
