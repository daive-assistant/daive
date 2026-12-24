/** The tabs of the Devtools, and the one the browser remembers (`localStorage`, `daive.devtools`). */

export const DEVTOOLS_TABS = ["world", "pageContext", "faults", "sandbox", "speed"] as const
export type DevtoolsTab = (typeof DEVTOOLS_TABS)[number]

export const TAB_KEY = "daive.devtools"

/** What the browser kept; anything it no longer knows is the first tab. */
export const parseTab = (stored: string | null): DevtoolsTab =>
  DEVTOOLS_TABS.find((tab) => tab === stored) ?? DEVTOOLS_TABS[0]
