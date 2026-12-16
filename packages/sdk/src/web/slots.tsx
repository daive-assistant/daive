import { Component, type ComponentType, createContext, type ReactNode, useContext } from "react"
import type { NavCategory } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Banner, Button } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import {
  type CompletionSource,
  type MentionProvider,
  type NavigationEntry,
  type NotificationCardProps,
  type OpenSessionsLink,
  type PaletteProvider,
  type PluginPage,
  PluginScopeContext,
  pluginScopeOf,
  type SessionPanel,
  type SessionSide,
  type SettingsSectionProps,
  type ShortcutSpec,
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
  /** By Claude Code's tool name; the first plugin that gives one wins. */
  readonly toolCards: ReadonlyMap<string, Contributed<ToolCardSpec>>
  /** By `<plugin id>/<kind>`: a plugin draws only its own notifications. */
  readonly notificationCards: ReadonlyMap<string, Contributed<ComponentType<NotificationCardProps>>>
  readonly sessionPanels: ReadonlyArray<Contributed<SessionPanel>>
  /** The sides that split a session's page, in the order of the plugins. */
  readonly sessionSides: ReadonlyArray<Contributed<SessionSide>>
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
  toolCards: new Map(),
  notificationCards: new Map(),
  sessionPanels: [],
  sessionSides: [],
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
