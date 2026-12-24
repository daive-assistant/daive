import { useAtomSet } from "@effect/atom-react"
import { useMemo } from "react"
import { keepSidePanel, type SidePanel, sidePanelAtom } from "./state.ts"

/** Unfolds a panel of the right side, or folds it when it is the one open; kept in this browser. */
export const useSidePanel = (): Readonly<Record<SidePanel, () => void>> => {
  const set = useAtomSet(sidePanelAtom)
  return useMemo(() => {
    const toggle = (panel: SidePanel) => () =>
      set((before) => {
        const next = before === panel ? null : panel
        keepSidePanel(next)
        return next
      })
    return { dave: toggle("dave"), devtools: toggle("devtools") }
  }, [set])
}
