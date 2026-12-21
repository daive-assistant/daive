import { type RefObject, useEffect, useState } from "react"
import { MARGIN } from "../model/list.ts"

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((id) => b.has(id))

/**
 * The tiles of `box` that cross it, `MARGIN` pixels more on each side: one `IntersectionObserver`
 * for the whole wall, its tiles found by `data-tile`, observed again when `ids` change. `null`
 * until it knows (or where the browser cannot tell): then every tile counts as seen.
 */
export const useVisible = (
  box: RefObject<HTMLElement | null>,
  ids: ReadonlyArray<string>,
): ReadonlySet<string> | null => {
  const [visible, setVisible] = useState<ReadonlySet<string> | null>(null)
  const key = ids.join("\n")
  useEffect(() => {
    const element = box.current
    if (element === null || typeof IntersectionObserver === "undefined") return
    const crossing = new Map<string, boolean>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute("data-tile")
          if (id !== null) crossing.set(id, entry.isIntersecting)
        }
        const next = new Set([...crossing].flatMap(([id, crosses]) => (crosses ? [id] : [])))
        setVisible((before) => (before !== null && same(before, next) ? before : next))
      },
      { root: element, rootMargin: `${MARGIN}px` },
    )
    for (const tile of element.querySelectorAll("[data-tile]")) observer.observe(tile)
    return () => observer.disconnect()
  }, [box, key])
  return visible
}
