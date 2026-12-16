import { useAtom, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { effectiveTheme } from "./interface.ts"
import { isStaleEcho, preferencesAtom, themeAtom, writeLocalTheme } from "./theme.ts"

const DARK = "(prefers-color-scheme: dark)"

/**
 * Keeps `data-theme` on `<html>` in step with the chosen theme, and with the system's as it
 * changes when the choice is `system` (`index.html` set it before any script). Takes the server's
 * preference as it comes; a server that does not serve it changes nothing. Renders nothing.
 */
export const ThemeSync = () => {
  const [theme, setTheme] = useAtom(themeAtom)
  const preferences = useAtomValue(preferencesAtom)
  const served = AsyncResult.isSuccess(preferences) ? preferences.value.theme : null
  const [systemDark, setSystemDark] = useState(() => matchMedia(DARK).matches)
  useEffect(() => {
    if (served === null || isStaleEcho(served)) return
    setTheme(served)
    writeLocalTheme(served)
  }, [served, setTheme])
  useEffect(() => {
    const query = matchMedia(DARK)
    const change = ({ matches }: MediaQueryListEvent) => setSystemDark(matches)
    query.addEventListener("change", change)
    return () => query.removeEventListener("change", change)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme(theme, systemDark)
  }, [theme, systemDark])
  return null
}
