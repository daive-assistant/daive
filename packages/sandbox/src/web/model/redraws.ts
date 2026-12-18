/**
 * What the page redraws, seen by a `MutationObserver`: "Finished nodes redrawn" counts the
 * elements taken out of a conversation (`role="log"`) and put back with the same text in the same
 * batch of changes: a node that was finished and should not have moved. It is measured on `main`
 * as on any branch, since it reads the page and nothing of its code. "Show what redraws" outlines
 * for `OUTLINE_MS` every element added, and the parent of every one removed.
 */

/** How long an element that was redrawn stays outlined. */
export const OUTLINE_MS = 400

/** What a batch of changes did under one parent: the texts of the elements it took out and put in. */
export interface ChangeBatch {
  /** Whether the parent is in a conversation. */
  readonly inLog: boolean
  readonly removed: ReadonlyArray<string>
  readonly added: ReadonlyArray<string>
}

/**
 * How many elements of conversations `batches` took out and put back with the same text: each
 * text put in is matched once with one taken out. An empty text matches nothing. Pure.
 */
export const redrawnIn = (batches: ReadonlyArray<ChangeBatch>): number => {
  const out = new Map<string, number>()
  for (const batch of batches) {
    if (!batch.inLog) continue
    for (const text of batch.removed) {
      if (text.trim() !== "") out.set(text, (out.get(text) ?? 0) + 1)
    }
  }
  let redrawn = 0
  for (const batch of batches) {
    if (!batch.inLog) continue
    for (const text of batch.added) {
      const left = out.get(text) ?? 0
      if (left === 0) continue
      out.set(text, left - 1)
      redrawn += 1
    }
  }
  return redrawn
}

/** The conversation selector: every conversation of Daive is a `log`. */
const LOG = '[role="log"]'

const elementsOf = (nodes: NodeList): ReadonlyArray<Element> =>
  [...nodes].filter((node): node is Element => node.nodeType === Node.ELEMENT_NODE)

const inLog = (node: Node): boolean =>
  node instanceof Element
    ? node.closest(LOG) !== null
    : (node.parentElement?.closest(LOG) ?? null) !== null

/** A watch on the page: its count so far, and its end. */
export interface RedrawWatch {
  readonly redrawn: () => number
  readonly stop: () => void
}

/** Counts the finished nodes redrawn under `root` (`redrawnIn`), batch by batch, until stopped. */
export const watchRedraws = (root: Node): RedrawWatch => {
  let redrawn = 0
  const observer = new MutationObserver((records) => {
    redrawn += redrawnIn(
      records.map((record) => ({
        inLog: inLog(record.target),
        removed: elementsOf(record.removedNodes).map((element) => element.textContent ?? ""),
        added: elementsOf(record.addedNodes).map((element) => element.textContent ?? ""),
      })),
    )
  })
  observer.observe(root, { childList: true, subtree: true })
  return {
    redrawn: () => redrawn,
    stop: () => observer.disconnect(),
  }
}

/** The outline of a redrawn element, in the theme's danger color. */
const OUTLINE = "2px solid var(--color-danger)"

/**
 * Outlines for `OUTLINE_MS` every element added under `root`, and the parent of every one
 * removed; fading, or fixed when the person asked for reduced motion. Gives its end.
 */
export const outlineRedraws = (root: Node, reducedMotion: boolean): (() => void) => {
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const outline = (element: HTMLElement) => {
    element.style.outline = OUTLINE
    element.style.outlineOffset = "-2px"
    if (!reducedMotion) {
      element.style.transition = `outline-color ${OUTLINE_MS}ms ease-out`
      requestAnimationFrame(() => {
        element.style.outlineColor = "transparent"
      })
    }
    const timer = setTimeout(() => {
      timers.delete(timer)
      element.style.removeProperty("outline")
      element.style.removeProperty("outline-offset")
      element.style.removeProperty("outline-color")
      element.style.removeProperty("transition")
    }, OUTLINE_MS)
    timers.add(timer)
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const element of elementsOf(record.addedNodes)) {
        if (element instanceof HTMLElement && !element.closest("#daive-devtools")) outline(element)
      }
      if (
        record.removedNodes.length > 0 &&
        record.target instanceof HTMLElement &&
        !record.target.closest("#daive-devtools")
      ) {
        outline(record.target)
      }
    }
  })
  observer.observe(root, { childList: true, subtree: true })
  return () => {
    observer.disconnect()
    for (const timer of timers) clearTimeout(timer)
  }
}
