import { useSyncExternalStore } from "react"

/** Whether the window is as `query` says (`(min-width: 1280px)`), followed live. */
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
