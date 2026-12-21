import { useAtomSet } from "@effect/atom-react"
import { useEffect } from "react"
import { tabShownAtom } from "../data/tiles.ts"

/** How long the tab stays hidden before the wall stops reading. */
export const HIDDEN_FOR = 10_000

/**
 * Whether the wall's tab shows, told to `tabShownAtom`: hidden for 10 s, the tree's stream closes
 * (and the glimpses, which only a shown tile reads); back, it reads at once.
 */
export const useTabShown = (): void => {
  const setShown = useAtomSet(tabShownAtom)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onChange = () => {
      clearTimeout(timer)
      if (document.visibilityState === "hidden") {
        timer = setTimeout(() => setShown(false), HIDDEN_FOR)
      } else setShown(true)
    }
    onChange()
    document.addEventListener("visibilitychange", onChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onChange)
      setShown(true)
    }
  }, [setShown])
}
