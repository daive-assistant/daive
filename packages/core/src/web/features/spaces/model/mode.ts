/**
 * The two modes of Daive: Build, the whole app, where I make and change things, and Focus, where I
 * work, space by space. The address says which: every page of Focus is under `/focus`. Pure.
 */
export type Mode = "build" | "focus"

export const FOCUS = "/focus"

export const modeOf = (path: string): Mode =>
  path === FOCUS || path.startsWith(`${FOCUS}/`) || path.startsWith(`${FOCUS}?`) ? "focus" : "build"

/** A new space, step by step; `?claude=1` opens Claude beside it. */
export const NEW = `${FOCUS}/new`
const CLAUDE = "?claude=1"
export const NEW_WITH_CLAUDE = `${NEW}${CLAUDE}`
export const draftRoute = (id: string, claude = false): string =>
  `${FOCUS}/drafts/${id}${claude ? CLAUDE : ""}`
