import { useSyncExternalStore } from "react"

/** From this width the sidebar is expanded by default; below, a rail of icons. */
export const WIDE = "(min-width: 1280px)"

/** Whether the window is at least as wide as `query` says, followed live. */
export const useMediaQuery = (query: string): boolean =>
  useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(query)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    () => matchMedia(query).matches,
    () => true,
  )
