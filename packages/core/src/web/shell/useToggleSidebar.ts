import { useMediaQuery } from "@daive/sdk/ui"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { useCallback } from "react"
import { keepCollapsed, sidebarCollapsedAtom, sidebarOverlayAtom } from "./state.ts"
import { WIDE } from "./useWide.ts"

/**
 * `Mod+B`, the collapse button and the palette's command: on a wide screen, folds the
 * sidebar into its rail or unfolds it, and keeps the choice; on a narrow one, shows the full
 * sidebar over the page, or hides it again.
 */
export const useToggleSidebar = (): (() => void) => {
  const wide = useMediaQuery(WIDE)
  const [collapsed, setCollapsed] = useAtom(sidebarCollapsedAtom)
  const setOverlay = useAtomSet(sidebarOverlayAtom)
  return useCallback(() => {
    if (wide) {
      keepCollapsed(!collapsed)
      setCollapsed(!collapsed)
    } else {
      setOverlay((shown) => !shown)
    }
  }, [wide, collapsed, setCollapsed, setOverlay])
}
