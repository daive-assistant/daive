import {
  categoryOf,
  categoryTitle,
  type Plugin,
  type PluginReload,
  PluginsMessages,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  EmptyState,
  List,
  ListSkeleton,
  type LucideIcon,
  Page,
  PageHeader,
  Row,
  StatusBadge,
  Switch,
  type Tone,
} from "@daive/sdk/ui"
import { causeTextOf, loadableOf, navigate, pluginsAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  CircleCheck,
  Clock,
  Power,
  Puzzle,
  RefreshCw,
  TriangleAlert,
  TriangleExclamationPoint,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { ShellMessages } from "../messages.ts"
import { reloadPluginAtom, restartDialogAtom, setPluginEnabledAtom } from "../plugins/reload.ts"

type StateKey = "active" | "failed" | "off" | "waits" | "previous"

/** Each state by an icon, a word and a tone: never by its color alone. */
const STATE: Readonly<
  Record<StateKey, { readonly label: Text; readonly tone: Tone; readonly icon: LucideIcon }>
> = {
  active: { label: ShellMessages.text("stateActive"), tone: "success", icon: CircleCheck },
  failed: {
    label: ShellMessages.text("stateFailed"),
    tone: "danger",
    icon: TriangleExclamationPoint,
  },
  off: { label: ShellMessages.text("stateOff"), tone: "neutral", icon: Power },
  waits: { label: PluginsMessages.text("stateWaits"), tone: "info", icon: Clock },
  previous: { label: PluginsMessages.text("statePrevious"), tone: "warning", icon: TriangleAlert },
}

/**
 * The state a row tells: a plugin that does not run is failed or off; else its last swap, waiting
 * or kept, says.
 */
const stateOf = (plugin: Plugin): StateKey => {
  if (plugin.state !== "active") return plugin.state
  if (plugin.reload?.outcome === "held") return "waits"
  if (plugin.reload?.outcome === "kept") return "previous"
  return "active"
}

/** What a row says of its plugin's last swap, under its meta line. */
const reloadLineOf = (reload: PluginReload): ReadonlyArray<Text> => {
  const said: Array<Text> = []
  switch (reload.outcome) {
    case "reloaded":
      said.push(PluginsMessages.text("reloadedAt", { at: reload.at, ms: reload.ms ?? 0 }))
      break
    case "kept":
      said.push(PluginsMessages.text("reloadKept", { error: reload.error ?? "" }))
      break
    case "held":
      said.push(
        PluginsMessages.text("reloadHeld", {
          first: reload.busy[0]?.label ?? "",
          more: Math.max(0, reload.busy.length - 1),
        }),
      )
      break
    case "failed":
      said.push(PluginsMessages.text("reloadFailed", { error: reload.error ?? "" }))
  }
  if (reload.storeChanged) said.push(PluginsMessages.text("storeChanged"))
  return said
}

const fileName = (file: string) => file.split("/").at(-1) ?? file

const PluginRow = ({ plugin }: { readonly plugin: Plugin }) => {
  const t = useT(ShellMessages)
  const text = useText()
  const reloadPlugin = useAtomSet(reloadPluginAtom, { mode: "promiseExit" })
  const setEnabled = useAtomSet(setPluginEnabledAtom, { mode: "promiseExit" })
  const openRestart = useAtomSet(restartDialogAtom)
  const [pending, setPending] = useState(false)
  const [turning, setTurning] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const key = stateOf(plugin)
  const state = STATE[key]
  const { manifest, reload } = plugin
  const reloadable = plugin.reloadable === true && plugin.state !== "off"
  const run = reload?.busy[0]?.href ?? null

  const onReload = async () => {
    setPending(true)
    setRefused(null)
    const exit = await reloadPlugin({ payload: { id: manifest.id } })
    setPending(false)
    if (exit._tag === "Failure") setRefused(causeTextOf(exit.cause))
  }

  const onTurn = async (enabled: boolean) => {
    setTurning(true)
    setRefused(null)
    const exit = await setEnabled({ payload: { id: manifest.id, enabled } })
    setTurning(false)
    if (exit._tag === "Failure") setRefused(causeTextOf(exit.cause))
  }

  // The error stays the plugin's own words: shown as a literal, never as markup.
  const details: Array<ReactNode> = []
  if (plugin.error !== null) details.push(<TextView key="error" text={plugin.error} />)
  if (reload !== undefined && reload !== null && plugin.state === "active") {
    const line = reloadLineOf(reload).map(text).join(" ")
    const files =
      reload.outcome === "reloaded" && reload.files.length > 0
        ? ` · ${reload.files.map(fileName).join(", ")}`
        : ""
    details.push(<span key="reload">{`${line}${files}`}</span>)
  }
  if (refused !== null) details.push(<TextView key="refused" text={refused} />)

  return (
    <Row
      leading={<Puzzle aria-hidden className="size-4 text-tertiary" />}
      title={manifest.name}
      badges={manifest.experimental === true ? <Badge>{t("experimental")}</Badge> : null}
      meta={[manifest.id, text(categoryTitle(categoryOf(manifest))), manifest.description]}
      details={details.length === 0 ? undefined : details}
      trailing={<StatusBadge tone={state.tone} icon={state.icon} label={text(state.label)} />}
      tone={key === "failed" ? "danger" : key === "previous" ? "warning" : undefined}
      controls={
        <>
          {key === "waits" ? (
            <Button size="sm" variant="secondary" onClick={() => openRestart(true)}>
              {t("restartNow")}
            </Button>
          ) : null}
          {key === "waits" && run !== null ? (
            <Button size="sm" variant="ghost" onClick={() => navigate(run)}>
              {t("showRun")}
            </Button>
          ) : null}
          {reloadable ? (
            <Button
              size="sm"
              variant="ghost"
              icon={RefreshCw}
              pending={pending}
              onClick={() => void onReload()}
            >
              {t("reload")}
            </Button>
          ) : null}
          <Switch
            checked={plugin.enabled}
            onChange={(enabled) => void onTurn(enabled)}
            label={t("pluginSwitch", { name: manifest.name })}
            labelHidden
            pending={turning}
            className="ml-2 mr-1"
          />
        </>
      }
    />
  )
}

/**
 * Every plugin the project lists, by name: its id, category, state, the switch that turns it on or
 * off on this machine and, when it does not run, why. Under a watched server, a plugin of the
 * project's own tells its last swap: reloaded, kept at its previous version, or waiting for what of
 * it runs, with Reload, Restart now and Show run.
 */
const PluginsPage = () => {
  const t = useT(ShellMessages)
  const plugins = useAtomValue(pluginsAtom)
  const title = t("pluginsTitle")
  return (
    <Page
      header={
        <PageHeader title={title} documentTitle={title} description={t("pluginsDescription")} />
      }
    >
      <AsyncContent
        state={loadableOf(plugins)}
        skeleton={<ListSkeleton rows={3} />}
        isEmpty={(list) => list.length === 0}
        empty={<EmptyState icon={Puzzle} title={t("noPlugins")} description={t("noPluginsHelp")} />}
        errorTitle={t("pluginsFailed")}
      >
        {(list) => (
          <List
            aria-label={t("pluginsCount", { count: list.length })}
            items={list.toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name))}
            getKey={(plugin) => plugin.manifest.id}
            renderRow={(plugin) => <PluginRow plugin={plugin} />}
          />
        )}
      </AsyncContent>
    </Page>
  )
}

export default PluginsPage
