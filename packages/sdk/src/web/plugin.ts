import type { AsyncResult, Atom, AtomRegistry } from "effect/reactivity"
import { type ComponentType, createContext, useContext } from "react"
import type {
  ActionDef,
  DrawnOutput,
  KindWait,
  LaunchPlan,
  NavCategory,
  Notification,
  Run,
  RunSummary,
  Session,
  TargetRef,
  TargetSummary,
  Text,
  ToolResult,
  ToolUse,
  Value,
} from "../contracts/index.ts"
import type { AnyPluginHandle } from "../plugin/index.ts"
import type { LucideIcon, Tint } from "../ui/index.ts"
import type { Host } from "./host.tsx"
import { pluginRoute } from "./router.tsx"
import type { NavAction } from "./shell.ts"

/** Any component that takes a `className` is an icon: a lucide icon, most of the time. */
export type IconComponent = ComponentType<{ readonly className?: string }>

/** The parameters of a route: `:name` segments, and `*` for a last star. */
export interface PageProps {
  readonly params: Readonly<Record<string, string>>
}

/** A page of a plugin, at `path` under the plugin's own route (`pluginRoute`). */
export interface PluginPage {
  /** Under `/p/<id>`: `/`, `/items/:id`, or a final `*`. */
  readonly path: string
  readonly component: ComponentType<PageProps>
  /** The window's title while the page shows, unless the page's own header sets one. */
  readonly title: Text
  /** `scroll` (default): the page scrolls; `fill`: its panes manage their own scroll. */
  readonly layout?: "scroll" | "fill"
  /**
   * Pages of one `frame`, with the same `component`, are one page: going from one to another keeps
   * it mounted, its state and the focus with it, whatever their parameters (a new draft's editor,
   * whose address changes once the draft exists). Each path its own page otherwise.
   */
  readonly frame?: string
}

/** A count next to an entry of the sidebar. `waiting`: what it counts waits for me. */
export interface NavBadge {
  readonly count: number
  readonly tone: "neutral" | "waiting"
  /**
   * The count cannot be read now (its source fails): the sidebar shows a mark with this sentence
   * instead of a count, never a stale one.
   */
  readonly unreadable?: Text | undefined
}

/** An entry of the sidebar that leads to a page of the plugin. */
export interface NavigationEntry {
  readonly label: Text
  /** Required: the collapsed rail shows the icon alone. */
  readonly icon: IconComponent
  /** A page of the plugin, `/` without one. */
  readonly path?: string
  /**
   * Its category in the sidebar (`NAV_CATEGORIES`): the plugin's own, from its manifest, without
   * one. Give one only for an entry that belongs elsewhere than the plugin.
   */
  readonly category?: NavCategory
  /**
   * Within its category, the lowest first, among the core's entries too (the core's first for the
   * same order); 100 without one.
   */
  readonly order?: number
  /** `null`: no badge. */
  readonly badge?: Atom.Atom<NavBadge | null>
  /** The route prefix that makes it active; its own route without one. */
  readonly match?: string
}

/**
 * A section of its own in the sidebar, for a plugin whose pages the person makes: its title folds
 * it, its rows follow `entries` as they come and go. The categories stay the core's: what a plugin
 * always shows is `navigation`.
 */
export interface NavigationSection {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`): what its fold is remembered under. */
  readonly id: string
  readonly label: Text
  /** The category it comes after; `work` without one. */
  readonly after?: NavCategory
  /**
   * Its rows, in their order (`category` and `order` are not read). The row lit is the one whose
   * route is the closest to the page shown. None: the section does not show.
   */
  readonly entries: Atom.Atom<ReadonlyArray<NavigationEntry>>
  /** The button beside its title (`+`), always there. */
  readonly action?: NavAction
}

/**
 * A link at the foot of the open sessions menu, in the header of the app: to a page of the plugin
 * that shows the open sessions its own way.
 */
export interface OpenSessionsLink {
  readonly label: Text
  readonly icon: IconComponent
  /** A page of the plugin, `/` without one. */
  readonly path?: string
}

/**
 * What a block of a conversation, and a plugin's card, needs of its session: it hardly ever
 * changes. A card that wants more reads `sessionAtom(id)`.
 */
export interface SessionFacts {
  readonly id: string
  /** The folder it works in. */
  readonly cwd: string
  /** The run that opened it. */
  readonly run: string | null
  /** How its spec draws the result it declares; `null` without one. */
  readonly outputForm: DrawnOutput | null
}

export interface ToolCardProps {
  readonly session: SessionFacts
  readonly use: ToolUse
  /** `null` while the tool runs. */
  readonly result: ToolResult | null
}

/**
 * A plugin's card for the calls of a tool, with how it shows: `open`, its body shows at once under
 * the call's line (the person can still fold it), and the call stands on its own line, never
 * folded into a group of calls. For what the person must see without looking for it: a proposal
 * to save, a question.
 */
export interface ToolCardSpec {
  /** Its body; without one, the call opens on what Daive shows of any call. */
  readonly card?: ComponentType<ToolCardProps>
  readonly open?: boolean
  /**
   * The call's line in the reader's words ("Reads my notes"), instead of the tool's raw name
   * ("Calls daive › notes_list"). A function words it from the call ("Clicks “Add to cart”"); its
   * input is Claude's and may still be arriving.
   */
  readonly label?: Text | ((use: ToolUse) => Text)
  /**
   * The id of a session side that shows what the call is about: the card that asks me about the
   * call offers to open it ("Show it") while it is closed.
   */
  readonly side?: string
}

/** A card alone (folded under its line, like Claude Code's own tools), or with how it shows. */
export type ToolCardSlot = ComponentType<ToolCardProps> | ToolCardSpec

/** The spec of a `toolCards` entry, whichever way the plugin gave it. */
export const toolCardSpecOf = (slot: ToolCardSlot): ToolCardSpec =>
  typeof slot === "object" && slot !== null && ("card" in slot || "label" in slot)
    ? slot
    : { card: slot as ComponentType<ToolCardProps> }

/** What a plugin's card for one of its own notifications receives. */
export interface NotificationCardProps {
  readonly notification: Notification
}

/** A panel next to the conversation of a session. */
export interface SessionPanel {
  readonly id: string
  readonly title: Text
  readonly component: ComponentType<{ readonly session: Session }>
  /** Whether the session has this panel; every session without it. */
  readonly when?: (session: Session) => boolean
}

/**
 * A side of a session's page (`WebPlugin.sessionSides`): a surface that splits the page, the
 * conversation staying on the left and the side on the right (an editor on the session's folder).
 * The core owns the split: a control in the session's header opens and closes it (named by
 * `openLabel`), its handle resizes it (a double click restores its first width), its width is kept
 * on this machine, one for every side, and what is open is kept per session. The plugin owns what
 * is inside: its `component` draws the whole side, its own bar included, and calls `onClose` from
 * its close button.
 *
 * A side that can show a file (`openFileLabel`) is offered by the cards of the conversation that
 * name one (Edit, Write, Read): their button opens the side on that file.
 */
export interface SessionSide {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`). */
  readonly id: string
  /** What the side is: its name for the screen reader, its place in the page context. */
  readonly title: Text
  readonly icon: LucideIcon
  /** The header control's name while the side is closed ("Open the editor"). */
  readonly openLabel: Text
  /** The same while it is open ("Close the editor"). */
  readonly closeLabel: Text
  /**
   * What a card of the conversation that names a file offers ("Open in the editor"). Without it,
   * the side is never asked for a file.
   */
  readonly openFileLabel?: Text | undefined
  /**
   * Shortcuts that open it on a session's page (`mod+e`). While it is open, they ask `focus`
   * first, and close it when there is none or it answers `false`.
   */
  readonly shortcut?: ReadonlyArray<string> | undefined
  /**
   * Called by `shortcut` while the side is open: `true` when the side took the focus (the
   * shortcut goes « to the other side » and the side stays open), `false` to close it as without.
   */
  readonly focus?: (() => boolean) | undefined
  /** Shortcuts that close it while it is open (`mod+shift+e`), whatever `focus` answers. */
  readonly closeShortcut?: ReadonlyArray<string> | undefined
  /**
   * Its first width, as a fraction of the session's page beside the conversation (`0.55`); the
   * core's own width without it. The width I give it then is kept for this side alone.
   */
  readonly width?: number | undefined
  /** Whether the session has this side; every session without it. */
  readonly when?: ((session: Session) => boolean) | undefined
  readonly component: ComponentType<SessionSideProps>
  /**
   * Asked before the page splits for it, from its control or a card: `split` opens the side (its
   * component receives `open`), `handled` leaves the page as it is (the plugin opened the file
   * elsewhere: a window of its own). The side splits the page without it.
   */
  readonly onOpen?: ((request: SideOpenRequest) => "split" | "handled") | undefined
}

/**
 * What a side is asked to open: a file, where in it, against what. Each request is a new object:
 * asking twice for the same file goes there twice.
 */
export interface SideOpen {
  /** Absolute, or relative to the session's folder. */
  readonly path: string
  /** From 1. */
  readonly line?: number
  /** From 1. */
  readonly column?: number
  /** A git revision to show the file against. */
  readonly diffWith?: string
  /** The call of a tool that edited it, by its id. */
  readonly toolUse?: string
  /**
   * What an edit wrote, to find where it is now: `text` is the edit's `new_string` (cut to 2 000
   * characters on a line end; the first part of a multi-edit), `offset` how many of its first lines
   * are the same as the lines of the `old_string`, so that the line to show is where `text` starts
   * plus `offset`. Given by the core for the card of an `Edit` or a `MultiEdit`; without it, only
   * `path` is known.
   */
  readonly find?: { readonly text: string; readonly offset: number }
}

/** What a side receives where it is drawn. */
export interface SessionSideProps {
  readonly session: Session
  /** The session's folder: its worktree when it has one. */
  readonly folder: string
  /** What a card asked it to open, `null` when nothing was asked. A new request, a new object. */
  readonly open: SideOpen | null
  /** Closes the side. */
  readonly onClose: () => void
}

/** What `SessionSide.onOpen` is told: the side is asked to open, on a file or on nothing. */
export interface SideOpenRequest {
  readonly session: Session
  readonly folder: string
  readonly open: SideOpen | null
}

/** A strip of a plugin above a session's composer (`WebPlugin.sessionStrips`). */
export interface SessionStrip {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`). */
  readonly id: string
  readonly component: ComponentType<{ readonly session: Session }>
  /** Whether the session shows it now; every session without it. */
  readonly when?: ((session: Session) => boolean) | undefined
}

/** A control of a plugin in a run's header (`WebPlugin.runActions`). */
export interface RunAction {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`). */
  readonly id: string
  readonly component: ComponentType<{ readonly run: Run }>
}

/** What a plugin does with one action of another's kind, a page of its own (`WebPlugin.actionLinks`). */
export interface ActionLink {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`). */
  readonly id: string
  /** The action kind (`script`): its plugin is one this plugin depends on. */
  readonly kind: string
  readonly label: Text
  readonly icon?: IconComponent
  /** The route for the action `name` of the kind. */
  readonly route: (name: string) => string
}

/** A page of the plugin that opens on a target (`TargetPages`). */
export interface TargetPage {
  /** Stable, within its group. */
  readonly key: string
  /** The kind of target it opens on, by its full name (`gitlab.merge_request`). */
  readonly kind: string
  readonly label: Text
  readonly icon: IconComponent
  readonly tint?: Tint
  /** One sentence, shown on the row I am on. */
  readonly description?: Text
  /** The whole route on `target` (`pluginRoute`). */
  readonly route: (target: TargetRef) => string
}

/** A group of links in the actions menu of one target (`WebPlugin.targetPages`). */
export interface TargetPages {
  /** In the plugin's namespace (`<id>` or `<id>.<x>`). */
  readonly id: string
  readonly label: Text
  /** Every page, whatever its kind: the menu keeps those of its target's. */
  readonly pages: Atom.Atom<ReadonlyArray<TargetPage>>
}

/** A result of the command palette. */
export interface PaletteItem {
  /** Stable, for the recent ones. */
  readonly key: string
  readonly title: string | Text
  readonly meta?: string | Text
  readonly icon?: IconComponent
  readonly keywords?: ReadonlyArray<string>
  readonly href?: string
  /** The target it stands for: gives the row its actions submenu (Right arrow). */
  readonly target?: TargetRef
  readonly run?: () => void
}

/** A group of the command palette, searched as the person types. */
export interface PaletteProvider {
  /** In the plugin's namespace, e.g. `todo.lists`. */
  readonly id: string
  readonly group: Text
  readonly icon: IconComponent
  /** 0: shown on open. */
  readonly minQuery?: number
  /**
   * One atom per (debounced) query, e.g. `Atom.family` over the plugin's `List…` RPC. The palette
   * unmounts the atom of an old query, which interrupts its fiber: that is the cancellation.
   */
  readonly search: (
    query: string,
  ) => Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<PaletteItem>, unknown>>
}

/** Where a `@` shortcut was chosen: the session whose composer it was typed in. */
export interface MentionContext {
  readonly session: Session
  /**
   * What the session works on, the most precise first: its run's targets, then its worktree,
   * then its workspace. Absent while the composer does not know them; empty for a session outside
   * any workspace.
   */
  readonly targets?: ReadonlyArray<TargetRef> | undefined
  /** The app's host: `launch` opens the launch dialog, `toast` tells something. */
  readonly host: Host
}

/** One choice of a `@` shortcut, as a row of the composer's list. */
export interface MentionItem {
  /** Unique among the items of its shortcut. */
  readonly key: string
  readonly title: string | Text
  /** Beside its title, dimmer: what it does, what it is. */
  readonly meta?: string | Text
  /** The shortcut's icon without one. */
  readonly icon?: IconComponent
  /**
   * What takes the place of `@<prefix><query>` in the message. Without one, the shortcut leaves
   * the message: it did its work by `run`.
   */
  readonly insert?: string
  /** What choosing it does, once the message changed: open a dialog, most of the time. */
  readonly run?: (context: MentionContext) => void
}

/**
 * A `@` shortcut of a session's composer. Typing `@<prefix>` lists its items, what follows the
 * prefix searching them (`@note-groceries`); while `@` and the start of the prefix are typed, the
 * shortcut is offered with its `label`, beside the files and folders the core completes.
 */
export interface MentionProvider {
  /** In the plugin's namespace, e.g. `notes.notes`. */
  readonly id: string
  /**
   * What follows `@`: lower case letters, digits and `-`, ending with `-` by custom (`note-`).
   * The first plugin that gives a prefix keeps it; one that starts like another's is left out.
   */
  readonly prefix: string
  /** What the shortcut does, in the reader's words: "Mention a note". */
  readonly label: Text
  readonly icon: IconComponent
  /**
   * One atom per query (what follows the prefix, maybe empty), as the palette's `search`: the
   * composer unmounts the atom of an old query.
   */
  readonly search: (
    query: string,
  ) => Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<MentionItem>, unknown>>
}

/** One choice of a `/` list in a session's composer: a command, most of the time. */
export interface Completion {
  /** Unique among the items of its source. */
  readonly key: string
  /** What takes the place of the message: `/review-pr `. */
  readonly insert: string
  /** As the row shows it, in the code font: `/review-pr`. */
  readonly title: string
  /** What it takes, in grey after the caret once chosen: `[pr-number]`. */
  readonly hint: string | null
  /** One line, cut to the row's width. */
  readonly description: string | null
  /** Where it comes from: "Mine", `api`. */
  readonly badge: Text | string | null
  /** Enter sends the message as it is when it is exactly this command (no argument to give). */
  readonly sends: boolean
}

/**
 * What a session's composer completes when the whole message is `trigger` and a word
 * (`/rev`). The core owns the list and its keys; the source only gives its items, for a session.
 */
export interface CompletionSource {
  /** In the plugin's namespace, e.g. `skills.commands`. */
  readonly id: string
  readonly trigger: "/"
  /** The list's name and its heading: "Skills". */
  readonly label: Text
  /** Added to the composer's placeholder: "/ for skills". */
  readonly hint: Text
  /** The items for `session`, all of them: the core filters and ranks them by what is typed. */
  readonly items: (
    session: Session,
  ) => Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<Completion>, unknown>>
}

/** The prefix of a `@` shortcut: lower case letters, digits and `-`, a letter first. */
export const MENTION_PREFIX = /^[a-z][a-z0-9-]{0,31}$/

/** A keyboard shortcut, listed in the `?` sheet. */
export interface ShortcutSpec {
  readonly id: string
  /**
   * `mod+k`, `?`, `g s` (a sequence), `x`; `shift+r` is not `r`. Physical keys, whatever the
   * layout: `digit1` to `digit9` (the keypad's too), `f8`, `right-meta`, `right-ctrl`, `right-alt`.
   */
  readonly keys: ReadonlyArray<string>
  readonly scope: "global" | "list" | "target" | "editor"
  readonly group: Text
  readonly label: Text
  /** The press; with `onRelease`, its start. */
  readonly run: () => void
  /**
   * The end of the press: the key or one of its modifiers comes up, or the press is lost (the
   * window loses the focus, the page is hidden, the shortcut is removed). Once per press. With it,
   * a key held down does not run `run` again.
   */
  readonly onRelease?: ((held: HeldKey) => void) | undefined
  /**
   * A key held, never a dialog's: it also works in a text field. A modifier alone is bound only
   * this way, by its physical name (`right-meta`, `right-ctrl`, `right-alt`).
   */
  readonly hold?: boolean | undefined
}

/** How a press of a shortcut with `onRelease` ended. */
export interface HeldKey {
  readonly heldMs: number
  /** Ended by losing the focus, the page or the shortcut, not by the key coming up. */
  readonly lost: boolean
  /** Another key was pressed meanwhile. */
  readonly used: boolean
  /** A click was made meanwhile (showing, not another key). */
  readonly clicked: boolean
}

/** What a plugin's settings section receives, below the form generated from its fields. */
export interface SettingsSectionProps {
  readonly plugin: string
}

/**
 * The web side of a plugin, the default export of its web entry. Everything is optional: a plugin
 * contributes what it has. Ids of `sessionSides`, `sessionStrips`, `runActions`, `palette`,
 * `mentions` and `composerCompletions`
 * and keys of `targetLooks` (a kind's full name, `<id>.<kind>`) are in the plugin's own namespace
 * (`<id>` or `<id>.<x>`); the app leaves the others out. Keys of `actionLooks` are action kinds,
 * whose names are global (`agent`): the first plugin that gives one keeps it.
 */
export interface WebPlugin {
  /** The id of its handle: the shell refuses to load it when its manifest says another. */
  readonly id: string
  readonly pages?: ReadonlyArray<PluginPage>
  readonly navigation?: ReadonlyArray<NavigationEntry>
  /** Sections of its own in the sidebar, whose rows come and go; ids in the plugin's namespace. */
  readonly navigationSections?: ReadonlyArray<NavigationSection>
  /**
   * How a call of a tool shows in a conversation, by the tool's name as Claude Code gives it:
   * `daiveToolName` for a tool of a plugin, `Bash` for a built-in one.
   */
  readonly toolCards?: Readonly<Record<string, ToolCardSlot>>
  /**
   * How a notification of this plugin shows, by its kind as declared in the server side's
   * `notices` (`{ greeted: GreetedCard }`), never prefixed: the app keys each card by
   * `<plugin id>/<kind>` and matches a notification's `source` and `kind`, so a plugin draws only
   * its own notifications.
   */
  readonly notificationCards?: Readonly<Record<string, ComponentType<NotificationCardProps>>>
  /** How the targets of its kinds look where the core draws them, by full kind name. */
  readonly targetLooks?: Readonly<Record<string, TargetLook>>
  /** How the actions of the kinds it registers look, by action kind (`agent`). */
  readonly actionLooks?: Readonly<Record<string, ActionLook>>
  /**
   * Links in the menu of one action of a kind, where the plugin that registers the kind lists or
   * edits it (`useActionLinks`); ids in the plugin's namespace.
   */
  readonly actionLinks?: ReadonlyArray<ActionLink>
  /**
   * Pages of the plugin that open on one target, listed after the actions in its menu
   * (`Host.ActionsMenu`): a link starts nothing. Ids in the plugin's namespace.
   */
  readonly targetPages?: ReadonlyArray<TargetPages>
  readonly sessionPanels?: ReadonlyArray<SessionPanel>
  /**
   * Surfaces that split a session's page beside its conversation (an editor on its folder), each
   * opened from a control in the session's header; ids in the plugin's namespace.
   */
  readonly sessionSides?: ReadonlyArray<SessionSide>
  /** Strips above a session's composer, ids in the plugin's namespace. */
  readonly sessionStrips?: ReadonlyArray<SessionStrip>
  /** Controls in a run's header, ids in the plugin's namespace. */
  readonly runActions?: ReadonlyArray<RunAction>
  readonly palette?: ReadonlyArray<PaletteProvider>
  /** `@` shortcuts of a session's composer (`@note-…`), ids in the plugin's namespace. */
  readonly mentions?: ReadonlyArray<MentionProvider>
  /** What `/` completes in a session's composer, ids in the plugin's namespace. */
  readonly composerCompletions?: ReadonlyArray<CompletionSource>
  readonly shortcuts?: ReadonlyArray<ShortcutSpec>
  /**
   * Mounted once over every page while the plugin runs, each in its own boundary: a dialog one of
   * its `shortcuts` opens wherever I am. Renders nothing until it has something to show.
   */
  readonly overlays?: ReadonlyArray<ComponentType>
  /**
   * Small controls in the bar under the page, on every page, aligned right: an icon button, most
   * of the time, that opens a popover of the plugin. Each renders in its own boundary, in the
   * order of the plugins.
   */
  readonly footer?: ReadonlyArray<ComponentType>
  /** Links at the foot of the open sessions menu, in the sidebar, in the order of the plugins. */
  readonly openSessionsLinks?: ReadonlyArray<OpenSessionsLink>
  /** Below the form generated from its declared settings, in Settings › Plugins › <id>. */
  readonly settingsSection?: ComponentType<SettingsSectionProps>
  /**
   * What the plugin keeps up whichever page is shown (a store that follows the sessions): mounted
   * once by the shell while the plugin runs, it draws nothing.
   */
  readonly background?: ComponentType
}

/** The web side of the plugin `plugin` (its handle, `definePlugin`), the default export of its web entry. */
export const defineWebPlugin = (
  plugin: Pick<AnyPluginHandle, "id">,
  side: Omit<WebPlugin, "id">,
): WebPlugin => ({ ...side, id: plugin.id })

/** The name Claude Code gives the tool `name` of the plugin `plugin` (`sessionTool`). */
export const daiveToolName = (plugin: string, name: string) =>
  `mcp__daive__${plugin.replaceAll("-", "_")}_${name}`

/** What a component of a plugin knows of the plugin it belongs to. */
export interface PluginScope {
  readonly id: string
  /** The route of the page `path` of this plugin. */
  readonly route: (path?: string) => string
}

export const PluginScopeContext = createContext<PluginScope | null>(null)

export const pluginScopeOf = (id: string): PluginScope => ({
  id,
  route: (path) => pluginRoute(id, path),
})

/** The plugin the component is rendered for. Throws outside a plugin's contribution. */
export const usePluginScope = (): PluginScope => {
  const scope = useContext(PluginScopeContext)
  if (scope === null) throw new Error("usePluginScope is read outside a plugin's component.")
  return scope
}

/** The look of a stage: an icon whose shape tells it apart, and its tone. */
export interface StageLook {
  readonly icon: IconComponent
  readonly tone?: "ok" | "warn" | "danger" | "neutral" | "info" | "accent"
}

/**
 * The targets of a kind a text may link to (`TargetLook.link`): the word that leads to them after
 * `@`, and how they are searched as the person types.
 */
export interface LinkSource {
  /**
   * What follows `@`, before `/`: lower case letters, digits and `-`, a letter first
   * (`merge-request`). The first plugin that gives a prefix keeps it.
   */
  readonly prefix: string
  /** Other words that lead to it (`mr`), never listed; a word already taken is left out. */
  readonly aliases?: ReadonlyArray<string>
  /**
   * One atom per query (what follows `/`, maybe empty: the most recent first): the editor
   * unmounts the atom of an old query, which interrupts its read.
   */
  readonly search: (
    query: string,
  ) => Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<LinkChoice>, unknown>>
}

/** One target a link source found. */
export interface LinkChoice {
  readonly target: TargetRef
  /** Its reference, what the text keeps after the prefix (`ENG-7`, `team/api!42`): one word. */
  readonly label: string
  readonly title: string
  /** What tells it apart beside its title, in the code font: a merge request's source branch. */
  readonly detail?: string
  /** Its stages now, most urgent first: the first one's look is shown. */
  readonly stages?: ReadonlyArray<string>
}

/**
 * How the targets of a kind look where the core draws them: its icon beside a target's chip (the
 * launch dialog's "On", a run's targets) and a workspace page's section of that kind. A list of
 * the plugin's own draws its rows itself (`TargetListFrame`).
 */
export interface TargetLook {
  readonly icon: IconComponent
  /**
   * "See all" from a workspace page: the path of the plugin's list (as its `pages`), narrowed to
   * what these targets have in common, or `null` for its first entry of the sidebar.
   */
  readonly listPath?: (targets: ReadonlyArray<TargetSummary>) => string | null
  /**
   * How each stage of the kind looks where the core draws it (the list frame's tabs, a
   * recommendation's chips): its icon, and a tone finer than the contract's. A stage without one
   * gets a dot in its contract tone.
   */
  readonly stages?: Readonly<Record<string, StageLook>>
  /**
   * What one target offers in the palette, beside its actions: "Open on the forge", "Refresh".
   * The core puts "Open" (its page in Daive) first.
   */
  readonly paletteCommands?: (target: TargetSummary) => ReadonlyArray<TargetCommand>
  /**
   * How a text of another plugin links to one of its targets: `@<prefix>/` lists them, what
   * follows searching, and the one chosen is written `@<prefix>/<label>`. Without it, the kind is
   * not offered there.
   */
  readonly link?: LinkSource
  /**
   * One target drawn beside another page (a session's side, opened from the targets it works
   * on): the plugin draws its body, read from its own source, with its loading, failure and not
   * found states; the core draws the bar above it (its icon, its reference, its page in Daive, its
   * page outside, Close). Without it, the core leads to its page instead.
   */
  readonly detail?: ComponentType<TargetDetailProps>
}

/** What `TargetLook.detail` receives: the target, as the catalog summarises it. */
export interface TargetDetailProps {
  readonly target: TargetSummary
}

/** A command of one target in the palette: a place to go, a page outside Daive, or a thing to do. */
export interface TargetCommand {
  /** Unique among the target's commands. */
  readonly key: string
  readonly title: Text
  readonly icon?: IconComponent
  /** A route of the app. */
  readonly href?: string
  /** A page outside Daive, opened in a new tab. */
  readonly url?: string
  /** What it does, given the app's atom registry (to set a mutation of the plugin's client). */
  readonly run?: (registry: AtomRegistry.AtomRegistry) => void
}

/** What an `ActionLook.Preview` receives. */
export interface ActionPreviewProps {
  readonly def: ActionDef
  readonly plan: LaunchPlan
  /** Sets inputs of the launch being drafted: each named input takes that value. */
  readonly choose: (inputs: Readonly<Record<string, Value>>) => void
}

/** What `ActionLook.runPage` says of the run's page of a kind. */
export interface RunPageLook {
  readonly panelFirst?: boolean
  readonly conversations?: "all" | "latest"
}

/** How the actions of a kind look, unless the person picked an icon or a color for one. */
export interface ActionLook {
  readonly icon: IconComponent
  /** The tint of its tile and of its icon in the actions menu; violet when it says none. */
  readonly tint?: Tint
  /**
   * "What will run": what a launch runs, in the launch dialog and in the card of a launch drafted
   * in a session. `choose(inputs)` sets inputs of the launch being drafted, as if I had typed
   * them (a number of the output clicked fills a field); the plan is computed again from them.
   */
  readonly Preview?: ComponentType<ActionPreviewProps>
  /** A section of the run's page. */
  readonly RunPanel?: ComponentType<{ readonly run: Run }>
  /**
   * How the run's page is laid out for this kind. `panelFirst`: the kind's `RunPanel` comes just
   * under the header and the core's state banner, before the conversations. `conversations`:
   * `"latest"` shows only the run's latest session; `"all"` (the default) shows each one.
   */
  readonly runPage?: RunPageLook
  /**
   * One of its own waits, where the core lists what a run waits on (its page, "Waiting for me"):
   * a form, a countdown. Without it, the core shows the wait's `reason`.
   */
  readonly WaitCard?: ComponentType<{ readonly run: RunSummary; readonly wait: KindWait }>
  /**
   * Where I write a new action of this kind ("New script", a route of the plugin): what the
   * composer's empty `@run-` list offers.
   */
  readonly create?: { readonly label: Text; readonly path: string }
}
