/**
 * "Recent": the last things I opened through the palette, kept in this browser
 * (`daive.palette.recent`), so that the palette shows them before I type. A snapshot of their
 * label and place: a session renamed since shows its old name until I open it again.
 */
export interface Recent {
  /** The palette row's id (`session:…`, `page:/runs`, `plugin:gitlab:mrs:team/api!42`). */
  readonly id: string
  readonly label: string
  readonly detail: string | null
  readonly meta: string | null
  /** Where it leads: what the palette opens again. */
  readonly href: string
}

export const RECENT_KEY = "daive.palette.recent"

/** How many it keeps. */
export const RECENT_MAX = 8

const isRecent = (value: unknown): value is Recent => {
  if (typeof value !== "object" || value === null) return false
  const one = value as Record<string, unknown>
  return (
    typeof one.id === "string" &&
    typeof one.label === "string" &&
    typeof one.href === "string" &&
    (one.detail === null || typeof one.detail === "string") &&
    (one.meta === null || typeof one.meta === "string")
  )
}

/** What the browser kept, or none when it is missing or not what Daive wrote. */
export const readRecents = (raw: string | null): ReadonlyArray<Recent> => {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isRecent).slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

/** `opened` first, once, the others after it, at most `RECENT_MAX`. */
export const withRecent = (recents: ReadonlyArray<Recent>, opened: Recent): ReadonlyArray<Recent> =>
  [opened, ...recents.filter((one) => one.id !== opened.id)].slice(0, RECENT_MAX)

/**
 * The footer's notes: the groups still searched, the groups that did not answer, each by its
 * heading, in their order; `null` when there is nothing to say.
 */
export const searchNotes = (
  groups: ReadonlyArray<{
    readonly heading: string
    readonly state: "ready" | "loading" | "failed"
  }>,
): { readonly searching: ReadonlyArray<string>; readonly failed: ReadonlyArray<string> } | null => {
  const searching = [
    ...new Set(groups.filter((one) => one.state === "loading").map((one) => one.heading)),
  ]
  const failed = [
    ...new Set(groups.filter((one) => one.state === "failed").map((one) => one.heading)),
  ]
  return searching.length === 0 && failed.length === 0 ? null : { searching, failed }
}
