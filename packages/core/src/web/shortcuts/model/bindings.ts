/**
 * The core's shortcuts, as data: the `?` sheet lists them, the conflict test reads them. `run`
 * lives with the component that can run it (`CoreShortcuts`); the ones a component handles by
 * itself (a list's `j`/`k`, a dialog's `Mod+Enter`) are listed here only, so that the sheet says
 * every key that works.
 */

/** The groups of the sheet, in its order; then one group per plugin. */
export type ShortcutGroupId = "everywhere" | "lists" | "session" | "dialogs"

export const SHORTCUT_GROUPS: ReadonlyArray<ShortcutGroupId> = [
  "everywhere",
  "lists",
  "session",
  "dialogs",
]

export type CoreShortcutId =
  | "palette"
  | "sheet"
  | "newSession"
  | "sidebar"
  | "goHome"
  | "deskOverlay"
  | "goSessions"
  | "goRuns"
  | "goWorkspaces"
  | "goPlugins"
  | "quotaMenu"
  | "pageSearch"
  | "close"
  | "listDown"
  | "listUp"
  | "listOpen"
  | "listMoveUp"
  | "listMoveDown"
  | "send"
  | "newLine"
  | "stop"
  | "sessionComposer"
  | "sessionNeedsMe"
  | "sessionBackground"
  | "sessionWork"
  | "sessionStopTask"
  | "sessionOverview"
  | "sessionNextThread"
  | "sessionPreviousThread"
  | "sessionDensity"
  | "primary"
  | "save"

export interface CoreBinding {
  readonly id: CoreShortcutId
  /** Each a binding of `keys.ts`: `mod+k`, `?`, `g s`. */
  readonly keys: ReadonlyArray<string>
  /** `global`: the app's listener runs it; the others are handled where they apply. */
  readonly scope: "global" | "list" | "target" | "editor"
  readonly group: ShortcutGroupId
}

export const CORE_BINDINGS: ReadonlyArray<CoreBinding> = [
  { id: "palette", keys: ["mod+k"], scope: "global", group: "everywhere" },
  { id: "sheet", keys: ["?"], scope: "global", group: "everywhere" },
  { id: "newSession", keys: ["c"], scope: "global", group: "everywhere" },
  { id: "sidebar", keys: ["mod+b"], scope: "global", group: "everywhere" },
  { id: "goHome", keys: ["g h"], scope: "global", group: "everywhere" },
  // The desk over any page; `g n` never from a field, where it is text.
  { id: "deskOverlay", keys: ["mod+.", "g n"], scope: "global", group: "everywhere" },
  { id: "goSessions", keys: ["g s"], scope: "global", group: "everywhere" },
  { id: "goRuns", keys: ["g r"], scope: "global", group: "everywhere" },
  { id: "goWorkspaces", keys: ["g w"], scope: "global", group: "everywhere" },
  { id: "goPlugins", keys: ["g p"], scope: "global", group: "everywhere" },
  // The menu of Claude's limit: who spends, and where the pace leads.
  { id: "quotaMenu", keys: ["g u"], scope: "global", group: "everywhere" },
  { id: "pageSearch", keys: ["/"], scope: "list", group: "everywhere" },
  { id: "close", keys: ["escape"], scope: "editor", group: "everywhere" },
  { id: "listDown", keys: ["j", "arrowdown"], scope: "list", group: "lists" },
  { id: "listUp", keys: ["k", "arrowup"], scope: "list", group: "lists" },
  { id: "listOpen", keys: ["enter"], scope: "list", group: "lists" },
  // A sortable list (`List sortable` of the SDK).
  { id: "listMoveUp", keys: ["alt+arrowup"], scope: "list", group: "lists" },
  { id: "listMoveDown", keys: ["alt+arrowdown"], scope: "list", group: "lists" },
  { id: "send", keys: ["enter"], scope: "editor", group: "session" },
  { id: "newLine", keys: ["shift+enter"], scope: "editor", group: "session" },
  { id: "stop", keys: ["escape"], scope: "editor", group: "session" },
  // A session's page (and a tile with the focus): registered there as `core.<id>`, never in a field.
  { id: "sessionComposer", keys: ["i"], scope: "target", group: "session" },
  { id: "sessionNeedsMe", keys: ["."], scope: "target", group: "session" },
  { id: "sessionBackground", keys: ["b"], scope: "target", group: "session" },
  { id: "sessionWork", keys: ["w"], scope: "target", group: "session" },
  // In the rows of the tasks under way, which handle it: the first press arms, the second stops.
  { id: "sessionStopTask", keys: ["x"], scope: "list", group: "session" },
  { id: "sessionOverview", keys: ["o"], scope: "target", group: "session" },
  // The threads in the margin that pass where I read: `t` the next, `Shift+T` the previous.
  { id: "sessionNextThread", keys: ["t"], scope: "target", group: "session" },
  { id: "sessionPreviousThread", keys: ["shift+t"], scope: "target", group: "session" },
  // How much the conversation draws: Summary, Normal, Everything.
  { id: "sessionDensity", keys: ["v"], scope: "target", group: "session" },
  { id: "primary", keys: ["mod+enter"], scope: "editor", group: "dialogs" },
  { id: "save", keys: ["mod+s"], scope: "editor", group: "dialogs" },
]

/** Where each `g` sequence leads. */
export const GO_TO: Readonly<Partial<Record<CoreShortcutId, string>>> = {
  goHome: "/",
  goSessions: "/sessions",
  goRuns: "/runs",
  goWorkspaces: "/workspaces",
  goPlugins: "/plugins",
}
