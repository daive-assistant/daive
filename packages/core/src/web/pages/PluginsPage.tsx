import { categoryOf, categoryTitle, type Plugin } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  EmptyState,
  List,
  ListSkeleton,
  type LucideIcon,
  Page,
  PageHeader,
  Row,
  StatusBadge,
  type Tone,
} from "@daive/sdk/ui"
import { loadableOf, pluginsAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { CircleCheck, Puzzle, TriangleExclamationPoint } from "lucide-react"
import { ShellMessages } from "../messages.ts"

const STATE: Readonly<
  Record<
    Plugin["state"],
    {
      readonly label: "stateActive" | "stateFailed"
      readonly tone: Tone
      readonly icon: LucideIcon
    }
  >
> = {
  active: { label: "stateActive", tone: "success", icon: CircleCheck },
  failed: { label: "stateFailed", tone: "danger", icon: TriangleExclamationPoint },
}

const PluginRow = ({ plugin }: { readonly plugin: Plugin }) => {
  const t = useT(ShellMessages)
  const text = useText()
  const state = STATE[plugin.state]
  const { manifest } = plugin
  return (
    <Row
      leading={<Puzzle aria-hidden className="size-4 text-tertiary" />}
      title={manifest.name}
      badges={manifest.experimental === true ? <Badge>{t("experimental")}</Badge> : null}
      meta={[manifest.id, text(categoryTitle(categoryOf(manifest))), manifest.description]}
      details={plugin.error === null ? undefined : <TextView text={plugin.error} />}
      trailing={<StatusBadge tone={state.tone} icon={state.icon} label={t(state.label)} />}
      tone={plugin.state === "failed" ? "danger" : undefined}
    />
  )
}

/** Every plugin the project lists, by name: its id, category, state and, failed, why. */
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
