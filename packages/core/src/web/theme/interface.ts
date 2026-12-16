/** How the interface looks: `system` follows the computer's setting. */
export type Theme = "system" | "light" | "dark"

export const THEMES: ReadonlyArray<Theme> = ["system", "light", "dark"]

/**
 * The `localStorage` key of the local copy of the theme, read by `index.html` too, so that the
 * first frame is painted in it before any script: a copy of the server's preference, written back
 * whenever it changes.
 */
export const LOCAL_PREFERENCES_KEY = "daive.preferences"

export const isTheme = (value: unknown): value is Theme =>
  value === "system" || value === "light" || value === "dark"

/** The local copy, as `index.html` reads it: anything unreadable is `system`. */
export const parseTheme = (stored: string | null): Theme => {
  if (stored === null) return "system"
  try {
    const value: unknown = JSON.parse(stored)
    if (typeof value !== "object" || value === null) return "system"
    const { theme } = value as { readonly theme?: unknown }
    return isTheme(theme) ? theme : "system"
  } catch {
    return "system"
  }
}

/** The local copy to write. */
export const formatTheme = (theme: Theme): string => JSON.stringify({ theme })

/** The theme the interface shows: the chosen one, or the system's. */
export const effectiveTheme = (theme: Theme, systemDark: boolean): "light" | "dark" =>
  theme === "system" ? (systemDark ? "dark" : "light") : theme

/**
 * Whether the server's `theme` is the echo of an older choice of this browser, to ignore: the
 * themes sent and not echoed yet are `sent`, oldest first. Returns what is still awaited after it.
 * An echo of the last one sent, or a theme this browser never sent (another window's), is taken.
 */
export const echoOf = (
  sent: ReadonlyArray<Theme>,
  theme: Theme,
): { readonly stale: boolean; readonly sent: ReadonlyArray<Theme> } => {
  const at = sent.indexOf(theme)
  if (at === -1) return { stale: false, sent: [] }
  const rest = sent.slice(at + 1)
  return { stale: rest.length > 0, sent: rest }
}
