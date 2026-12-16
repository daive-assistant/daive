import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { Atom } from "effect/reactivity"
import { useCallback } from "react"
import { echoOf, formatTheme, LOCAL_PREFERENCES_KEY, parseTheme, type Theme } from "./interface.ts"

const readLocal = (): Theme => {
  try {
    return parseTheme(localStorage.getItem(LOCAL_PREFERENCES_KEY))
  } catch {
    return "system"
  }
}

/** Writes the local copy, read by `index.html` at the next load. */
export const writeLocalTheme = (theme: Theme): void => {
  try {
    localStorage.setItem(LOCAL_PREFERENCES_KEY, formatTheme(theme))
  } catch {
    // A browser that refuses storage still shows the choice until the next load.
  }
}

/**
 * The theme the interface follows: the local copy at start (the one `index.html` painted), then
 * the server's as `WatchPreferences` gives it, then what the person picks.
 */
export const themeAtom = Atom.make(readLocal()).pipe(Atom.keepAlive)

/**
 * The person's preferences as the server keeps them, followed live. A server that does not serve
 * them fails this atom, and the interface keeps its local copy.
 */
export const preferencesAtom = watchAtom(DaiveClient, "WatchPreferences", undefined).pipe(
  Atom.keepAlive,
)

/**
 * Kept alive: the palette that calls it closes at once, and a mutation whose last reader leaves
 * is interrupted, its save lost.
 */
const saveThemeAtom = DaiveClient.mutation("SetPreferences").pipe(Atom.keepAlive)

/** The themes sent and whose echo has not come back yet, oldest first. */
let sent: ReadonlyArray<Theme> = []

/** Whether the server's `theme` is the echo of an older save of this browser, to ignore. */
export const isStaleEcho = (theme: Theme): boolean => {
  const echo = echoOf(sent, theme)
  sent = echo.sent
  return echo.stale
}

/**
 * Changes the theme, from the sidebar's switch or the palette: at once here, then saved on the
 * server; whether the server saved it. A server that does not save it leaves the choice in this
 * browser.
 */
export const useSetTheme = (): ((theme: Theme) => Promise<boolean>) => {
  const [, setTheme] = useAtom(themeAtom)
  const save = useAtomSet(saveThemeAtom, { mode: "promiseExit" })
  return useCallback(
    async (theme) => {
      setTheme(theme)
      writeLocalTheme(theme)
      sent = [...sent, theme]
      const exit = await save({ payload: { patch: { theme } } })
      if (Exit.isFailure(exit)) sent = sent.filter((one) => one !== theme)
      return Exit.isSuccess(exit)
    },
    [setTheme, save],
  )
}
