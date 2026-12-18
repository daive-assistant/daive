/**
 * The Devtools panel as the browser remembers it (`localStorage`, `daive.devtools`): open or not,
 * the tab shown, its size.
 */

export const DEVTOOLS_TABS = ["world", "pageContext", "faults", "sandbox", "speed"] as const
export type DevtoolsTab = (typeof DEVTOOLS_TABS)[number]

/** `compact`: a column in the corner; `large`: most of the window's height and a wider column. */
export type PanelSize = "compact" | "large"

export interface PanelState {
  readonly open: boolean
  readonly tab: DevtoolsTab
  readonly size: PanelSize
}

export const PANEL_KEY = "daive.devtools"

export const DEFAULT_PANEL: PanelState = { open: false, tab: "world", size: "compact" }

const isTab = (value: unknown): value is DevtoolsTab =>
  (DEVTOOLS_TABS as ReadonlyArray<unknown>).includes(value)

/** What the browser kept; anything unreadable falls back to the defaults, field by field. */
export const parsePanel = (stored: string | null): PanelState => {
  if (stored === null) return DEFAULT_PANEL
  try {
    const value: unknown = JSON.parse(stored)
    if (typeof value !== "object" || value === null) return DEFAULT_PANEL
    const { open, tab, size } = value as Record<string, unknown>
    return {
      open: open === true,
      tab: isTab(tab) ? tab : DEFAULT_PANEL.tab,
      size: size === "large" ? "large" : "compact",
    }
  } catch {
    return DEFAULT_PANEL
  }
}

export const formatPanel = (state: PanelState): string => JSON.stringify(state)
