import {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react"
import type {
  PageReading,
  Reuse,
  RunStart,
  Session,
  Subject,
  TargetRef,
  Text,
  Value,
} from "../contracts/index.ts"
import { PluginScopeContext, type ShortcutSpec } from "./plugin.ts"

/**
 * What a launch dialog starts from: values of its inputs by name, a workspace and when the run
 * leaves the queue. A value given here wins over the one a target's field would give; the person
 * can still change it. A whole `LaunchRequest` fits, as "Run again" gives one.
 */
export interface LaunchPrefill {
  readonly inputs?: Readonly<Record<string, Value>>
  readonly workspace?: string | null
  /**
   * How the launch leaves the queue, as the dialog's "Launch" sends it (`NotBefore`: "Not before
   * 14:00", for a sentence that says "once"). Absent: in its turn. "Start now" still wins.
   */
  readonly start?: RunStart
}

/** What `Host.launch` opens the launch dialog with. */
export interface LaunchInput {
  readonly targets: ReadonlyArray<TargetRef>
  /** The action to launch; without one, the dialog lets the person pick. */
  readonly subject?: Subject
  /** Values to start from, as "Run again" does with what a run confirmed. */
  readonly prefill?: LaunchPrefill
  /**
   * Once launched: `open` (default) goes to the session it opened, or to its run; `stay` only
   * closes the dialog, for a surface that shows the new session where it is.
   */
  readonly after?: "open" | "stay"
  /**
   * Told the id of the run once launched, from the dialog or at once (`Host.LaunchButton`). With
   * `after: "stay"`, a page tries an action in place: it keeps the id, follows the run (`runAtom`:
   * its status, `outputs`, `error`) and shows what it asks (`Host.RunWaits`). Once per run of a `batch`.
   */
  readonly onLaunched?: (run: string) => void
  /**
   * The targets are a batch (a selection of a list): one run per target, the inputs I type the
   * same for all, those drawn from a target resolved for each. With a single target, the dialog
   * is the plain one.
   */
  readonly batch?: boolean
  /**
   * Start again from kept steps (`LaunchRequest.reuse`): the dialog sends it with what I confirm,
   * and plans in the folder of the run it adopts. Mine alone: never with `batch`.
   */
  readonly reuse?: Reuse | null
  /** The page launches it for the data it shows, and why (`LaunchRequest.reading`). */
  readonly reading?: PageReading | undefined
}

/** What `Host.launchNow` launches: one action whose inputs a page already has. */
export interface LaunchNowInput
  extends Pick<LaunchInput, "targets" | "prefill" | "reuse" | "reading"> {
  readonly subject: Subject
  /**
   * What to do when something is missing (a workspace to pick, a value): the launch dialog asks me
   * (the default); `false`: nothing is launched, for a launch that is not the answer to a click.
   */
  readonly ask?: boolean
}

/** How `Host.launchNow` went: the run is followed with `runAtom`, what it asks with `RunWaits`. */
export type LaunchOutcome =
  | { readonly _tag: "Launched"; readonly run: string }
  /** The server refused it, with why. */
  | { readonly _tag: "Refused"; readonly message: Text }
  /** Something was missing, and I closed the dialog, left the page, or was not asked. */
  | { readonly _tag: "NotLaunched" }

/** A toast: references and states only, never what someone wrote. */
export interface HostToast {
  readonly title: Text
  readonly body?: Text
  readonly tone?: "neutral" | "working" | "waiting" | "success" | "danger"
  /** One thing to do from the toast, "Undo" after a removal; the toast closes after it. */
  readonly action?: { readonly label: Text; readonly onClick: () => void }
}

/**
 * A conversation whose session is not made yet: its intro, its suggestions and its composer show,
 * and the first message I send makes the session, not before. A surface that offers Claude
 * (a dock, a panel) opens nothing until I write to it.
 */
export interface NewSession {
  /** Where what I type is kept until then, across pages: the surface's own key. */
  readonly key: string
  /** Makes the session: its id, or why it could not be made (the message is then given back). */
  readonly create: () => Promise<{ readonly session: string } | { readonly failure: Text }>
  /** The first message is in the session made for it: the surface shows that session now. */
  readonly onCreated: (session: string) => void
}

/** What `Host.SessionConversation` shows a session with. */
export interface SessionConversationProps {
  /** The session's id, or how to make it with the first message (`NewSession`). */
  readonly session: string | NewSession
  /** Before the first message: what the session is for. */
  readonly intro?: ReactNode
  /** Before the first message: messages sent in one click. */
  readonly suggestions?: ReadonlyArray<string>
  /** Put in the composer, the caret at its end, each time `key` changes. */
  readonly prefill?: { readonly text: string; readonly key: number }
  /** An answer of Claude ended: what it may have changed is read again. */
  readonly onTurnEnded?: () => void
  /** The session's model and effort, above the conversation. */
  readonly options?: boolean
  /** What the composer says while nothing is under way, instead of the generic words. */
  readonly placeholder?: string
}

/**
 * What `Host.SessionTile` shows a session with. Not the `sessionPanels` slot (a panel beside a
 * session's conversation on its page): a whole live session, for a surface that shows several.
 */
export interface SessionTileProps {
  /** The session's id; one Daive no longer holds shows its header and a line that says so. */
  readonly session: string
  /** The surface's own buttons, at the end of the header's first line. */
  readonly actions: ReactNode
  /** Fills its parent's height (a tile on a wall); its own height otherwise. */
  readonly fills?: boolean
  /** The composer's id, so that the surface can focus it. */
  readonly composerId?: string
  /**
   * Where the focus goes once the tile can take it: `"composer"` its field, `"request"` the card
   * of what the session asks me; `null` (the default) leaves it where it is. Taken once per value:
   * the surface gives `null` then the value again to ask again.
   */
  readonly focus?: "request" | "composer" | null
  /** Escape in the field: it leaves the field and calls this, instead of stopping the turn. */
  readonly onEscape?: () => void
  /**
   * `false`: the tile is shown without being read (`useShowing` with `glance`): no toast while
   * the window has the focus, nothing marked read. `true` (the default): it is read as its page is.
   */
  readonly marksRead?: boolean
}

/** What `Host.SessionRequest` shows: one request of a session, by its id. */
export interface SessionRequestProps {
  readonly session: Session
  /** The id of the request shown: an answer is always to this one, never to one that came since. */
  readonly request: string
  /**
   * `full`: the card as the session's page draws it. `compact`: one line, with `Allow` and `Deny`
   * when `askOf` says `simple`, else `Read and answer`; never `Always allow`.
   */
  readonly size: "full" | "compact"
  /** `Read and answer` was pressed: the surface opens the session where the card can be read. */
  readonly onRead?: (() => void) | undefined
}

/** What `Host.SessionGlimpse` shows. */
export interface SessionGlimpseProps {
  readonly session: Session
  /** How many lines it shows at most: the last ones. */
  readonly rows: number
}

/** What `Host.RunTile` shows a run with. */
export interface RunTileProps {
  /** The run's id; one Daive does not know shows a line that says so. */
  readonly run: string
  /** The surface's own buttons, after the plugins' (`runActions`) at the end of the header. */
  readonly actions?: ReactNode
  /** Fills its parent's height (a tile on a wall); its own height otherwise. */
  readonly fills?: boolean | undefined
}

/** What `Host.LaunchButton` launches, and how it says so. */
export interface LaunchButtonProps {
  /** What it launches, as `Host.launch` takes it: with `reuse`, it says what is kept. */
  readonly input: LaunchInput
  /** Its words: `Run to here`. */
  readonly label: Text
  /** A key combination it answers while it is mounted, shown in it (`mod+enter`). */
  readonly shortcut?: string
}

/** What `Host.RunWaits` shows: what one run asks of me. */
export interface RunWaitsProps {
  /** The run whose waits are drawn: a child's are read on the child. */
  readonly run: string
  /** Less room between the cards, and a shorter rendering of what a question shows. */
  readonly compact?: boolean
}

/** Another way out of the close dialog, beside closing (a tile's "Remove the tile"). */
export interface CloseInstead {
  readonly label: Text
  /** What choosing it does, in one sentence under the choices. */
  readonly help: Text
  readonly onChosen: () => void
}

/** What `Host.CloseSessionDialog` asks about. */
export interface CloseSessionDialogProps {
  /** The session's id; once Daive no longer holds it, the dialog closes. */
  readonly session: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly instead?: CloseInstead | undefined
}

/**
 * The core UI a plugin needs and only the app can build, since it needs core data. The SDK
 * declares it; the app gives the implementations, from its features (the catalog's and the runs'
 * for the members about targets and runs).
 */
export interface Host {
  /** The core's menu of the actions that apply to `targets`. */
  readonly ActionsMenu: ComponentType<{
    readonly targets: ReadonlyArray<TargetRef>
    readonly align?: "start" | "end"
    /** `outline`: a bordered button, beside other bordered ones (a page's header). */
    readonly variant?: "quiet" | "outline"
  }>
  /** The one recommended action of `target`, as a button. */
  readonly NextStepButton: ComponentType<{ readonly target: TargetRef }>
  /** A target as a chip: its kind's icon, its reference, a link to its page. */
  readonly TargetChip: ComponentType<{ readonly target: TargetRef; readonly label?: string }>
  /** The runs launched on `target`. */
  readonly WhatRanHere: ComponentType<{ readonly target: TargetRef }>
  /** What Daive does on `target` now: "Running" or "Waiting for me" from runs; nothing when idle. */
  readonly ActivityBadge: ComponentType<{ readonly target: TargetRef }>
  /**
   * The links of a target as chips, a guess marked as one. `except`: targets not to show (the
   * workspace a worktree row already sits in); `exceptKinds`: kinds not to show (a row shows only
   * the work other kinds link to it).
   */
  readonly TargetLinks: ComponentType<{
    readonly target: TargetRef
    readonly except?: ReadonlyArray<TargetRef>
    readonly exceptKinds?: ReadonlyArray<string>
  }>
  /**
   * "Recent runs" under a list page: the last runs of one action kind as the runs list shows
   * them, and the way to all of them. Nothing until one ran.
   */
  readonly RecentRuns: ComponentType<{ readonly kind: string }>
  /** Opens the launch dialog; never launches by itself. */
  readonly launch: (input: LaunchInput) => void
  /**
   * Launches without the dialog when nothing is missing, as `LaunchButton` does, for a page whose
   * own control is the launch (a form's submit). It is my launch, planned and checked by the core
   * as any other: call it from my gesture alone, or with `ask: false` for what a page reads by
   * itself. The page stays; a second call while one is under way is a second launch.
   */
  readonly launchNow: (input: LaunchNowInput) => Promise<LaunchOutcome>
  /**
   * The core's launch button, the one a plugin places instead of a « Launch » of its own: it says
   * on what it launches and what is kept (from `input.reuse`); a click launches at once when the
   * plan needs nothing of me, and opens the launch dialog otherwise (a value to type, a workspace
   * to pick, a batch).
   */
  readonly LaunchButton: ComponentType<LaunchButtonProps>
  /** A link to a session, by its name. */
  readonly SessionLink: ComponentType<{ readonly session: string }>
  /**
   * A session's conversation and composer, without the page: for a plugin's own panel. Requests
   * are answered in place.
   */
  readonly SessionConversation: ComponentType<SessionConversationProps>
  /**
   * A live session in a panel, as its page shows it in less room: a compact header (its title,
   * status, folder and mode, the model, effort and mode selects while it is tall enough), the
   * conversation with its turns bar and strips, the composer. Its keys (`[`, `]`, `mod+f`) act
   * only while the focus is inside it; every Escape it handles is `preventDefault`ed. Its root is
   * a size container.
   */
  readonly SessionTile: ComponentType<SessionTileProps>
  /**
   * What a session asks me, answered by the core's own buttons (`useRequestAnswer`'s pace): the
   * request shown, or `Answered elsewhere` for 4 s once another surface answered it.
   */
  readonly SessionRequest: ComponentType<SessionRequestProps>
  /**
   * The last things a session did, in the words of its page (what Claude said, the tools it
   * called, what it asked me), `rows` lines at most, the last ones; its `lastWords` while the
   * server has none yet; nothing when there is nothing to tell. It reads the server's glimpses
   * only while it is mounted.
   */
  readonly SessionGlimpse: ComponentType<SessionGlimpseProps>
  /**
   * A run in a tile, beside `SessionTile` (`RunTileView`, wired by the app on `runAtom` and
   * `workAtom`): its title and state, the plugins' buttons and the surface's; what it asks me,
   * answered in place, else the tree of what it started; in a tile under 320 px high, how far it
   * went.
   */
  readonly RunTile: ComponentType<RunTileProps>
  /**
   * The core's cards for what `run` asks of me: a write that waits for my yes (`Confirm`) and a
   * question (`Ask`: its title, what it shows as Markdown with who wrote it, its fields, its
   * choices, `1` … `9` picking one), answered through `AnswerWait`, which a plugin never calls
   * itself. Every wait of `run` of those two; a child run's are read on the child. Nothing when
   * it asks nothing.
   */
  readonly RunWaits: ComponentType<RunWaitsProps>
  /**
   * The session's clash with another worktree (the collision radar), as a chip that opens its
   * card; nothing when there is none. `compact`: its one word, `Clash`.
   */
  readonly SessionClash: ComponentType<{ readonly session: string; readonly compact?: boolean }>
  /**
   * "Close the session?", as the session's page asks it: keep or remove a worktree Daive made, or
   * review its changes; it runs `CloseSession` and shows its refusal. `instead` adds another way
   * out beside closing.
   */
  readonly CloseSessionDialog: ComponentType<CloseSessionDialogProps>
  readonly toast: (toast: HostToast) => void
  /** Adds a shortcut to the registry (and the `?` sheet) until the returned function is called. */
  readonly registerShortcut: (spec: ShortcutSpec) => () => void
  /** The composers of the sessions, by session id. */
  readonly composer: HostComposer
}

/** What a plugin may do with a session's composer: write in it, never send. */
export interface HostComposer {
  /**
   * Puts `text` where the caret is, a space each side when missing; never sends. Only into a
   * composer on the page, or one that was in the last two minutes; `false` otherwise. The text
   * shows "Inserted by <plugin>" and `Undo` until I type in that field.
   */
  readonly insert: (
    session: string,
    text: string,
    options?: { readonly focus?: boolean | undefined },
  ) => boolean
  /** Gives the focus to the session's composer on the page; `false` when none is there. */
  readonly focus: (session: string) => boolean
  /** The session whose composer had the focus last, while on the page; else the page's session; else `null`. */
  readonly current: () => string | null
}

/** The app's composers, told which plugin inserts: what `HostComposer` signs with. */
export interface AppComposer {
  readonly insert: (
    plugin: string,
    session: string,
    text: string,
    options?: { readonly focus?: boolean | undefined },
  ) => boolean
  readonly focus: (session: string) => boolean
  readonly current: () => string | null
}

/**
 * What the app gives `HostContext`: the host, with a composer told who inserts. `useHost` signs
 * the insertions with the plugin it is read under (`PluginBoundary`), and refuses them outside one.
 */
export interface AppHost extends Omit<Host, "composer"> {
  readonly composer: AppComposer
}

export const HostContext = createContext<AppHost | null>(null)

/** `app`'s host as `plugin` sees it (`null`: outside a plugin, where nothing is inserted). Pure. */
export const hostFor = (app: AppHost, plugin: string | null): Host => ({
  ...app,
  composer: {
    insert: (session, text, options) =>
      plugin === null ? false : app.composer.insert(plugin, session, text, options),
    focus: app.composer.focus,
    current: app.composer.current,
  },
})

/** The host the app gives. Throws outside the app (a plugin's tests give their own). */
export const useHost = (): Host => {
  const app = useContext(HostContext)
  const plugin = useContext(PluginScopeContext)?.id ?? null
  const host = useMemo(() => (app === null ? null : hostFor(app, plugin)), [app, plugin])
  if (host === null) throw new Error("useHost is read outside the app: no HostContext above.")
  return host
}

/** The core's menu of the actions that apply to `targets`. */
export const ActionsMenu: Host["ActionsMenu"] = (props) => {
  const { ActionsMenu: Component } = useHost()
  return <Component {...props} />
}

/** The one recommended action of `target`, as a button. */
export const NextStepButton: Host["NextStepButton"] = (props) => {
  const { NextStepButton: Component } = useHost()
  return <Component {...props} />
}

/** A target as a chip: its kind's icon, its reference, a link to its page. */
export const TargetChip: Host["TargetChip"] = (props) => {
  const { TargetChip: Component } = useHost()
  return <Component {...props} />
}

/** The runs launched on `target`. */
export const WhatRanHere: Host["WhatRanHere"] = (props) => {
  const { WhatRanHere: Component } = useHost()
  return <Component {...props} />
}

/** What Daive does on `target` now: runs, or waits for me; nothing when idle. */
export const ActivityBadge: Host["ActivityBadge"] = (props) => {
  const { ActivityBadge: Component } = useHost()
  return <Component {...props} />
}

/** The targets linked to `target`. */
export const TargetLinks: Host["TargetLinks"] = (props) => {
  const { TargetLinks: Component } = useHost()
  return <Component {...props} />
}

/** The last runs of one action kind, and the way to all of them. */
export const RecentRuns: Host["RecentRuns"] = (props) => {
  const { RecentRuns: Component } = useHost()
  return <Component {...props} />
}

/** The core's launch button: launches at once when nothing is missing, else opens the dialog. */
export const LaunchButton: Host["LaunchButton"] = (props) => {
  const { LaunchButton: Component } = useHost()
  return <Component {...props} />
}

/** Opens the launch dialog: `useLaunch()({ targets, subject })`. Never launches by itself. */
export const useLaunch = (): ((input: LaunchInput) => void) => useHost().launch

/** Launches at once when nothing is missing (`Host.launchNow`). */
export const useLaunchNow = (): Host["launchNow"] => useHost().launchNow

/** A link to a session, by its name. */
export const SessionLink: Host["SessionLink"] = (props) => {
  const { SessionLink: Component } = useHost()
  return <Component {...props} />
}

/** A session's conversation and composer, in a plugin's panel. */
export const SessionConversation: Host["SessionConversation"] = (props) => {
  const { SessionConversation: Component } = useHost()
  return <Component {...props} />
}

/** A live session in a panel of its own, its keys scoped to it (`Host.SessionTile`). */
export const SessionTile: Host["SessionTile"] = (props) => {
  const { SessionTile: Component } = useHost()
  return <Component {...props} />
}

/** What a session asks me, compact or whole (`Host.SessionRequest`). */
export const SessionRequest: Host["SessionRequest"] = (props) => {
  const { SessionRequest: Component } = useHost()
  return <Component {...props} />
}

/** The last things a session did (`Host.SessionGlimpse`). */
export const SessionGlimpse: Host["SessionGlimpse"] = (props) => {
  const { SessionGlimpse: Component } = useHost()
  return <Component {...props} />
}

/** A run in a tile (`Host.RunTile`). */
export const RunTile: Host["RunTile"] = (props) => {
  const { RunTile: Component } = useHost()
  return <Component {...props} />
}

/** What a run asks of me, answered by the core's cards (`Host.RunWaits`). */
export const RunWaits: Host["RunWaits"] = (props) => {
  const { RunWaits: Component } = useHost()
  return <Component {...props} />
}

/** The session's clash with another worktree, as a chip (`Host.SessionClash`). */
export const SessionClash: Host["SessionClash"] = (props) => {
  const { SessionClash: Component } = useHost()
  return <Component {...props} />
}

/** The close dialog of a session (`Host.CloseSessionDialog`). */
export const CloseSessionDialog: Host["CloseSessionDialog"] = (props) => {
  const { CloseSessionDialog: Component } = useHost()
  return <Component {...props} />
}

/** Registers `spec` while the component is mounted; `deps` as for `useEffect`. */
export const useShortcut = (spec: ShortcutSpec, deps: ReadonlyArray<unknown>): void => {
  const { registerShortcut } = useHost()
  // The caller names what `spec` depends on.
  useEffect(() => registerShortcut(spec), [registerShortcut, ...deps])
}
