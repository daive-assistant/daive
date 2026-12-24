import { Atom } from "effect/reactivity"
import { FOLDED_KEY, readFolded } from "../nav/sidebar.ts"

/**
 * What the shell's overlays and its sidebar show, readable from anywhere in the app: the
 * palette, the `?` sheet and the sidebar's rail are opened by shortcuts, buttons and commands.
 */

/** The palette's state lives in the SDK, so that pages and plugins may open it too. */
export { type PaletteOpening, paletteAtom } from "@daive/sdk/web"

export const shortcutSheetAtom = Atom.make(false).pipe(Atom.keepAlive)

/** Where the choice of a collapsed sidebar is kept. */
const COLLAPSED_KEY = "daive.sidebar.collapsed"

const readCollapsed = (): boolean => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "true"
  } catch {
    return false
  }
}

/** Whether I folded the sidebar into its rail on a wide screen; kept in this browser. */
export const sidebarCollapsedAtom = Atom.make(readCollapsed()).pipe(Atom.keepAlive)

/** Keeps the choice for the next load. */
export const keepCollapsed = (collapsed: boolean): void => {
  try {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed))
  } catch {
    // A browser that refuses storage still folds it until the next load.
  }
}

/** On a narrow screen, the full sidebar shown over the page until the next navigation. */
export const sidebarOverlayAtom = Atom.make(false).pipe(Atom.keepAlive)

/** Where the sidebar keeps which entries show their rows (the workspaces under Workspaces). */
const OPEN_ROWS_KEY = "daive.sidebar.open"

const readOpenRows = (): ReadonlyArray<string> => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OPEN_ROWS_KEY) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter((key) => typeof key === "string") : []
  } catch {
    return []
  }
}

/** The sidebar entries whose rows I unfolded; folded by default, kept in this browser. */
export const sidebarOpenRowsAtom = Atom.make(readOpenRows()).pipe(Atom.keepAlive)

/** Keeps the unfolded entries for the next load. */
export const keepOpenRows = (keys: ReadonlyArray<string>): void => {
  try {
    localStorage.setItem(OPEN_ROWS_KEY, JSON.stringify(keys))
  } catch {
    // A browser that refuses storage still keeps them unfolded until the next load.
  }
}

const readFoldedCategories = (): ReadonlyArray<string> => {
  try {
    return readFolded(localStorage.getItem(FOLDED_KEY))
  } catch {
    return readFolded(null)
  }
}

/** The groups of the sidebar I folded; Contributing until I choose, kept in this browser. */
export const sidebarFoldedAtom = Atom.make(readFoldedCategories()).pipe(Atom.keepAlive)

/** Keeps the folded categories for the next load. */
export const keepFolded = (folded: ReadonlyArray<string>): void => {
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify(folded))
  } catch {
    // A browser that refuses storage still keeps them folded until the next load.
  }
}

/** What unfolds beside the page from the rail on the right. */
export type SidePanel = "dave" | "devtools"

const SIDE_PANEL_KEY = "daive.side"

const readSidePanel = (): SidePanel | null => {
  try {
    const stored = localStorage.getItem(SIDE_PANEL_KEY)
    return stored === "dave" || stored === "devtools" ? stored : null
  } catch {
    return null
  }
}

/** The panel unfolded on the right, `null` when folded; kept in this browser. */
export const sidePanelAtom = Atom.make<SidePanel | null>(readSidePanel()).pipe(Atom.keepAlive)

/** Keeps the panel for the next load. */
export const keepSidePanel = (panel: SidePanel | null): void => {
  try {
    if (panel === null) localStorage.removeItem(SIDE_PANEL_KEY)
    else localStorage.setItem(SIDE_PANEL_KEY, panel)
  } catch {
    // A browser that refuses storage still shows it until the next load.
  }
}
