/**
 * The focus and the selection of the page, kept when the desk shows over it and given back when it
 * goes: a dialog no trigger opened gives the focus back to nothing (Radix gives it to its trigger
 * only). The text itself is not kept here: the composer's lives in an atom of its own.
 */

/** Where the focus was, and what was selected there. */
export interface KeptFocus {
  readonly element: HTMLElement
  /** In a field: the caret, or what was selected. */
  readonly field: {
    readonly start: number | null
    readonly end: number | null
    readonly direction: "forward" | "backward" | "none" | null
  } | null
  /** Elsewhere (a `contenteditable`, text selected on the page): the ranges of the selection. */
  readonly ranges: ReadonlyArray<Range>
}

const isField = (element: Element): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement

/** A field whose caret can be read: a text input throws on `selectionStart` for some types. */
const caretOf = (element: HTMLInputElement | HTMLTextAreaElement): KeptFocus["field"] => {
  try {
    return {
      start: element.selectionStart,
      end: element.selectionEnd,
      direction: element.selectionDirection,
    }
  } catch {
    return null
  }
}

/** Where the focus is now, and its selection; `null` when nothing holds it. */
export const keepFocus = (): KeptFocus | null => {
  const element = document.activeElement
  if (!(element instanceof HTMLElement) || element === document.body) return null
  const selection = window.getSelection()
  const ranges: Array<Range> = []
  if (selection !== null && !isField(element)) {
    for (let at = 0; at < selection.rangeCount; at++)
      ranges.push(selection.getRangeAt(at).cloneRange())
  }
  return { element, field: isField(element) ? caretOf(element) : null, ranges }
}

/** Gives the focus back where it was, its caret or its selection with it, if it is still there. */
export const giveFocusBack = (kept: KeptFocus | null): void => {
  if (kept === null || !kept.element.isConnected) return
  kept.element.focus({ preventScroll: true })
  const element = kept.element
  if (isField(element) && kept.field !== null && kept.field.start !== null) {
    try {
      element.setSelectionRange(
        kept.field.start,
        kept.field.end ?? kept.field.start,
        kept.field.direction ?? undefined,
      )
    } catch {
      // A field whose kind has no caret: the focus alone comes back.
    }
    return
  }
  if (kept.ranges.length === 0) return
  const selection = window.getSelection()
  if (selection === null) return
  selection.removeAllRanges()
  for (const range of kept.ranges) selection.addRange(range)
}
