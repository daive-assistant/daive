import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import {
  Component,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from "react"
import type { NavCategory, Text } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Banner, Button } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import {
  type ActionLink,
  type ActionLook,
  type CompletionSource,
  type MentionProvider,
  type NavigationEntry,
  type NavigationSection,
  type NotificationCardProps,
  type OpenSessionsLink,
  type PaletteProvider,
  type PluginPage,
  PluginScopeContext,
  pluginScopeOf,
  type RunAction,
  type SessionPanel,
  type SessionSide,
  type SessionStrip,
  type SettingsSectionProps,
  type ShortcutSpec,
  type TargetLook,
  type TargetPage,
  type TargetPages,
  type ToolCardSpec,
  type WebPlugin,
} from "./plugin.ts"
import { hrefOf } from "./router.tsx"

/** A plugin that runs, with what its web side contributes. */
export interface LoadedPlugin {
  readonly id: string
  readonly name: string
  /**
   * Its category, from its manifest (`categoryOf`): where its sidebar entries go unless one says
   * otherwise. `FALLBACK_CATEGORY` without one.
   */
  readonly category?: NavCategory
  readonly web: WebPlugin
}

/** A contribution, with the plugin it comes from. */
export interface Contributed<A> {
  readonly plugin: string
  readonly value: A
}

/**
 * What the plugins that run contribute to the app, merged. Ids outside a plugin's namespace are
 * left out; every contribution renders inside a `PluginBoundary`.
 */
export interface PluginSlots {
  /** The plugins that run and whose web side loaded, in the order of their names. */
  readonly plugins: ReadonlyArray<LoadedPlugin>
  readonly pages: ReadonlyArray<Contributed<PluginPage>>
  readonly navigation: ReadonlyArray<Contributed<NavigationEntry>>
  /** The sections of their own in the sidebar, in the order of the plugins. */
  readonly navigationSections: ReadonlyArray<Contributed<NavigationSection>>
  /** By Claude Code's tool name; the first plugin that gives one wins. */
  readonly toolCards: ReadonlyMap<string, Contributed<ToolCardSpec>>
  /** By `<plugin id>/<kind>`: a plugin draws only its own notifications. */
  readonly notificationCards: ReadonlyMap<string, Contributed<ComponentType<NotificationCardProps>>>
  /**
   * By full target kind (`<plugin>.<kind>`), each in its plugin's namespace (`lookSlotsOf`); a
   * kind without one looks the core's way.
   */
  readonly targetLooks: ReadonlyMap<string, Contributed<TargetLook>>
  /** By action kind, the first plugin that gives one keeping it (`lookSlotsOf`). */
  readonly actionLooks: ReadonlyMap<string, Contributed<ActionLook>>
  /** The links of the plugins in the menu of one action, in the order of the plugins. */
  readonly actionLinks: ReadonlyArray<Contributed<ActionLink>>
  /** The pages that open on a target, in the order of the plugins. */
  readonly targetPages: ReadonlyArray<Contributed<TargetPages>>
  readonly sessionPanels: ReadonlyArray<Contributed<SessionPanel>>
  /** The sides that split a session's page, in the order of the plugins. */
  readonly sessionSides: ReadonlyArray<Contributed<SessionSide>>
  /** The strips above a session's composer, in the order of the plugins. */
  readonly sessionStrips: ReadonlyArray<Contributed<SessionStrip>>
  /** The controls of a run's header, in the order of the plugins. */
  readonly runActions: ReadonlyArray<Contributed<RunAction>>
  readonly palette: ReadonlyArray<Contributed<PaletteProvider>>
  /** The `@` shortcuts of a session's composer, each prefix once. */
  readonly mentions: ReadonlyArray<Contributed<MentionProvider>>
  /** What `/` completes in a session's composer, in the order of the plugins. */
  readonly completions: ReadonlyArray<Contributed<CompletionSource>>
  readonly shortcuts: ReadonlyArray<Contributed<ShortcutSpec>>
  /** Mounted once by the shell, over every page. */
  readonly overlays: ReadonlyArray<Contributed<ComponentType>>
  /** The controls of the bar under the page, aligned right, in the order of the plugins. */
  readonly footer: ReadonlyArray<Contributed<ComponentType>>
  /** The links at the foot of the open sessions menu, in the order of the plugins. */
  readonly openSessionsLinks: ReadonlyArray<Contributed<OpenSessionsLink>>
  /** By plugin id. */
  readonly settingsSections: ReadonlyMap<string, ComponentType<SettingsSectionProps>>
  /** What each plugin keeps up whichever page is shown (`WebPlugin.background`). */
  readonly backgrounds: ReadonlyArray<Contributed<ComponentType>>
  /**
   * While the plugins that run are still read or loaded: what they bring (a sidebar entry) may
   * still arrive, so a place for it is kept rather than filled later.
   */
  readonly loading?: boolean | undefined
}

export const NO_SLOTS: PluginSlots = {
  plugins: [],
  pages: [],
  navigation: [],
  navigationSections: [],
  toolCards: new Map(),
  notificationCards: new Map(),
  targetLooks: new Map(),
  actionLooks: new Map(),
  actionLinks: [],
  targetPages: [],
  sessionPanels: [],
  sessionSides: [],
  sessionStrips: [],
  runActions: [],
  palette: [],
  mentions: [],
  completions: [],
  shortcuts: [],
  overlays: [],
  footer: [],
  openSessionsLinks: [],
  settingsSections: new Map(),
  backgrounds: [],
}

export const SlotsContext = createContext<PluginSlots>(NO_SLOTS)

/** What the plugins that run contribute, as the app merged it. */
export const useSlots = (): PluginSlots => useContext(SlotsContext)

/** The looks of the kinds of target the plugins give, by full kind name; empty before any. */
export const useTargetLooks = (): ReadonlyMap<string, Contributed<TargetLook>> =>
  useSlots().targetLooks

/** The looks of the action kinds the plugins give, by action kind; empty before any. */
export const useActionLooks = (): ReadonlyMap<string, Contributed<ActionLook>> =>
  useSlots().actionLooks

/** The links other plugins put in the menu of an action of the kind `kind`; empty before any. */
export const useActionLinks = (kind: string): ReadonlyArray<ActionLink> => {
  const { actionLinks } = useSlots()
  return useMemo(
    () => actionLinks.filter(({ value }) => value.kind === kind).map(({ value }) => value),
    [actionLinks, kind],
  )
}

/** The pages of one group that open on a kind of target. */
export interface TargetPageGroup {
  readonly id: string
  readonly label: Text
  readonly pages: ReadonlyArray<TargetPage>
}

/** The pages of the plugins that open on a target of the kind `kind`, by group; empty before any. */
export const useTargetPages = (kind: string | null): ReadonlyArray<TargetPageGroup> => {
  const { targetPages } = useSlots()
  const atom = useMemo(
    () =>
      Atom.make(
        (get): ReadonlyArray<TargetPageGroup> =>
          kind === null
            ? []
            : targetPages.flatMap(({ value }) => {
                const pages = get(value.pages).filter((page) => page.kind === kind)
                return pages.length === 0 ? [] : [{ id: value.id, label: value.label, pages }]
              }),
      ),
    [targetPages, kind],
  )
  return useAtomValue(atom)
}

/**
 * The looks the plugins give, merged for `PluginSlots`: a target look keyed outside its plugin's
 * namespace (`<id>` or `<id>.<x>`) is left out and told to `report`, and so is an action look
 * another plugin gave first (an action kind's name is global: `agent`). Pure.
 */
export const lookSlotsOf = (
  plugins: ReadonlyArray<LoadedPlugin>,
  report: (message: string) => void,
): {
  readonly targetLooks: ReadonlyMap<string, Contributed<TargetLook>>
  readonly actionLooks: ReadonlyMap<string, Contributed<ActionLook>>
} => {
  const targetLooks = new Map<string, Contributed<TargetLook>>()
  const actionLooks = new Map<string, Contributed<ActionLook>>()
  for (const { id, web } of plugins) {
    for (const [kind, value] of Object.entries(web.targetLooks ?? {})) {
      if (kind !== id && !kind.startsWith(`${id}.`)) {
        report(`The plugin ${id} gives the target look "${kind}", outside its namespace: left out.`)
        continue
      }
      targetLooks.set(kind, { plugin: id, value })
    }
    for (const [kind, value] of Object.entries(web.actionLooks ?? {})) {
      const first = actionLooks.get(kind)
      if (first !== undefined) {
        report(
          `The plugin ${id} gives a look for the action kind ${kind}, which ${first.plugin} gave first: left out.`,
        )
        continue
      }
      actionLooks.set(kind, { plugin: id, value })
    }
  }
  return { targetLooks, actionLooks }
}

const PluginFailed = ({
  plugin,
  error,
  onRetry,
}: {
  readonly plugin: string
  readonly error: string
  readonly onRetry: () => void
}) => {
  const t = useT(SdkWebMessages)
  return (
    <Banner
      tone="danger"
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t("retry")}
          </Button>
          <Button size="sm" variant="ghost" href={hrefOf("/plugins")}>
            {t("seePlugins")}
          </Button>
        </>
      }
    >
      {t("pluginFailed", { plugin })}
      <span className="mt-1 line-clamp-2 block font-mono text-small break-all">{error}</span>
    </Banner>
  )
}

/**
 * What a plugin renders, kept apart from the app: it knows which plugin it is
 * (`usePluginScope`), and a failure of its own shows in its place instead of taking the page down.
 * A failure is forgotten when `resetKey` changes (the route of a page): another page of the same
 * pattern renders again instead of keeping the last one's failure, without mounting it anew.
 */
export class PluginBoundary extends Component<
  { readonly plugin: string; readonly resetKey?: string; readonly children: ReactNode },
  { readonly error: string | null }
> {
  override state: { readonly error: string | null } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  override componentDidUpdate(previous: { readonly resetKey?: string }) {
    if (previous.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null })
    }
  }

  override render() {
    const { error } = this.state
    if (error !== null) {
      // Retrying mounts the contribution again, from a clean state.
      return (
        <PluginFailed
          plugin={this.props.plugin}
          error={error}
          onRetry={() => this.setState({ error: null })}
        />
      )
    }
    return (
      <PluginScopeContext value={pluginScopeOf(this.props.plugin)}>
        {this.props.children}
      </PluginScopeContext>
    )
  }
}
