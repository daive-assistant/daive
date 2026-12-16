import { type RefObject, useEffect } from "react"
import { matchRangesOf } from "../../model/turnsModel.ts"

/** The names of the highlights `index.css` paints: every match, and those of the hit shown. */
const ALL = "daive-search"
const CURRENT = "daive-search-current"

const registryOf = (): HighlightRegistry | null =>
  typeof CSS !== "undefined" && "highlights" in CSS ? CSS.highlights : null

/**
 * Paints where the search's `query` shows in the conversation under `root`, in amber, the hit
 * `hit` (an item's `seq`) brighter, without touching the DOM React draws (CSS Custom Highlight
 * API). The hit's element gets `data-search-marked` when a match of it is painted: its ring is
 * then not needed. Runs again as the conversation grows (`version`). A browser without the API
 * keeps the ring alone.
 */
export const useSearchHighlight = (
  root: RefObject<HTMLElement | null>,
  query: string,
  hit: number | null,
  version: number,
) => {
  useEffect(() => {
    const registry = registryOf()
    const element = root.current
    if (registry === null || element === null || query.trim() === "") return
    const marked = hit === null ? null : element.querySelector<HTMLElement>(`[data-seq="${hit}"]`)
    const all: Array<Range> = []
    const current: Array<Range> = []
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const [start, end] of matchRangesOf(node.textContent ?? "", query)) {
        const range = new Range()
        range.setStart(node, start)
        range.setEnd(node, end)
        all.push(range)
        if (marked?.contains(node) === true) current.push(range)
      }
    }
    registry.set(ALL, new Highlight(...all))
    registry.set(CURRENT, new Highlight(...current))
    if (marked !== null && current.length > 0) marked.dataset.searchMarked = ""
    return () => {
      registry.delete(ALL)
      registry.delete(CURRENT)
      if (marked !== null) delete marked.dataset.searchMarked
    }
  }, [root, query, hit, version])
}
