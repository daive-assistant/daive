import type { Issue } from "@daive/sdk/contracts"
import type { XY } from "@daive/sdk/ui"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import type { Fate } from "../../shared/rpcs.ts"
import { START } from "./exits.ts"

/**
 * What the bench's page reads of its canvas, pure: the card an arrow key goes to, and the line that
 * says what a change runs again.
 */

/**
 * Whether the bench says that `step` cannot watch the target tried: a wait on its state, when its
 * kind does not read it (`followed` false; `null` while it is not known).
 */
export const watchesUnfollowed = (step: Step, followed: boolean | null): boolean =>
  step.kind === "wait" && step.until !== undefined && followed === false

/**
 * The issues of a document by the card that shows them: the deepest step whose place holds them,
 * the Launch card for what is about the workflow itself. The Launch card first, then the steps.
 */
export const issuesByCard = (
  document: WorkflowDocument,
  issues: ReadonlyArray<Issue>,
): ReadonlyMap<string, ReadonlyArray<Issue>> => {
  const placed = allSteps(document.steps)
  const cardOf = (at: string): string => {
    let card = START
    let depth = -1
    for (const one of placed) {
      if ((at === one.at || at.startsWith(`${one.at}.`)) && one.at.length > depth) {
        card = one.step.id
        depth = one.at.length
      }
    }
    return card
  }
  const by = new Map<string, Array<Issue>>()
  for (const issue of issues) {
    const card = cardOf(issue.at ?? "")
    by.set(card, [...(by.get(card) ?? []), issue])
  }
  return new Map(
    [START, ...placed.map((one) => one.step.id)].flatMap((card) => {
      const list = by.get(card)
      return list === undefined ? [] : [[card, list] as const]
    }),
  )
}

/** What the draft's file holds as the editor last wrote or read it. */
export interface Written {
  readonly document: WorkflowDocument
  readonly digest: string
  /**
   * What the file held before my writes: the watch of the file tells a write of mine a moment
   * after it answered, and says one of these until then.
   */
  readonly before: ReadonlySet<string>
}

/** The file as it is read, nothing of mine on its way. */
export const readAs = (document: WorkflowDocument, digest: string): Written => ({
  document,
  digest,
  before: new Set(),
})

/** The file once a write of mine answered `digest`. */
export const wroteAs = (
  written: Written | null,
  document: WorkflowDocument,
  digest: string,
): Written => ({
  document,
  digest,
  before: new Set(written === null ? [] : [...written.before, written.digest]),
})

/** Whether the file, watched, changed by another hand than mine: Claude, or another tab. */
export const isForeign = (written: Written, watched: string): boolean =>
  watched !== written.digest && !written.before.has(watched)

/** The watch told my last write: what the file held before is no news of mine any more. */
export const caughtUp = (written: Written, watched: string): Written =>
  watched === written.digest && written.before.size > 0
    ? readAs(written.document, written.digest)
    : written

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

export { keyOfStep } from "../../shared/bench.ts"
