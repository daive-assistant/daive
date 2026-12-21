import { type PluginSettingsState, pageField } from "@daive/sdk/contracts"
import { useHasText, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
  SkeletonText,
} from "@daive/sdk/ui"
import {
  hrefOf,
  loadableOf,
  navigate,
  type PageProps,
  PluginBoundary,
  pluginsAtom,
  usePageContext,
  useSlots,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FileCode, Puzzle } from "lucide-react"
import { useEffect } from "react"
import { FileNote } from "../components/FileNote.tsx"
import { PluginForm } from "../components/PluginForm.tsx"
import { SettingsFrame } from "../components/SettingsFrame.tsx"
import { appInfoAtom } from "../data/appInfo.ts"
import { pluginSettingsAtom } from "../data/pluginSettings.ts"
import { SettingsWebMessages } from "../messages.ts"
import { secretsFileOf } from "../model/files.ts"
import { tabOf } from "../model/pluginForm.ts"

/** Where a plugin with nothing to set sends: its line on the plugins' page. */
const ToPlugins = () => {
  useEffect(() => navigate("/plugins", { replace: true }), [])
  return <FormSkeleton />
}

/** The place of the form while the tabs are read. */
const FormSkeleton = () => (
  <Card className="flex flex-col gap-5">
    {[0, 1].map((row) => (
      <div key={row} className="flex flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-control-md w-full" />
        <SkeletonText lines={1} />
      </div>
    ))}
  </Card>
)

/** Where its secrets are kept; its values are where the header says, not said twice. */
const Files = ({ tab }: { readonly tab: PluginSettingsState }) => {
  const t = useT(SettingsWebMessages)
  const info = useAtomValue(appInfoAtom)
  if (!AsyncResult.isSuccess(info)) return null
  if (!tab.fields.some((field) => field.type === "secret")) return null
  return (
    <FileNote
      label={t("secretsFile")}
      path={secretsFileOf(info.value.home)}
      note={t("secretsNote")}
    />
  )
}

/**
 * `#/settings/plugins/:id`: a plugin's tab, generated from the fields it declares, under what it
 * reads of my sessions when its manifest declares it (`reads`): its values
 * with "Save", its secrets each with its own "Save" (stored in the vault, never shown back), the
 * values the project fixes read only, "Test connection"; then its own `settingsSection`, if it
 * brings one.
 */
const PluginSettingsTab = ({ params }: PageProps) => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("settings.plugin"),
      plugin: pageField.technical(params.id ?? null),
    },
  })
  const t = useT(SettingsWebMessages)
  const plugins = useAtomValue(pluginsAtom)
  const settings = useAtomValue(pluginSettingsAtom)
  const slots = useSlots()
  const hasText = useHasText()
  const id = params.id ?? ""
  const plugin = AsyncResult.isSuccess(plugins)
    ? plugins.value.find(({ manifest, state }) => manifest.id === id && state === "active")
    : undefined
  const Section = slots.settingsSections.get(id)

  if (AsyncResult.isSuccess(plugins) && plugin === undefined) {
    return (
      <SettingsFrame title={t("plugin")}>
        <EmptyState
          icon={Puzzle}
          size="section"
          title={t("pluginUnknown")}
          description={t("pluginUnknownHelp")}
          primary={
            <Button variant="secondary" href={hrefOf("/plugins")}>
              {t("seePlugins")}
            </Button>
          }
        />
      </SettingsFrame>
    )
  }

  return (
    <SettingsFrame
      title={plugin?.manifest.name ?? t("plugin")}
      description={plugin?.manifest.description}
      current={`/settings/plugins/${id}`}
    >
      <nav aria-label={t("plugin")} className="-mt-2 flex items-center gap-1.5 text-small">
        {plugin?.manifest.experimental === true ? (
          <>
            <Badge>{t("experimental")}</Badge>
            <span aria-hidden className="text-tertiary">
              ·
            </span>
          </>
        ) : null}
        <a
          href={hrefOf("/plugins")}
          className="inline-flex items-center gap-1 rounded-sm text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Puzzle aria-hidden className="size-3.5" />
          {t("pluginsPage")}
        </a>
      </nav>
      {plugin?.manifest.reads?.includes("sessionEdits") === true ? (
        <p className="flex items-start gap-2 text-small text-secondary">
          <FileCode aria-hidden className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">{t("readsSessionEdits")}</span>
        </p>
      ) : null}
      <AsyncContent
        state={loadableOf(settings)}
        skeleton={<FormSkeleton />}
        errorTitle={t("pluginReadFailed")}
      >
        {(states) => {
          const tab = tabOf(states, id)
          // A plugin without settings has no tab: an old link leads to the plugins' page.
          if (tab === undefined) return Section === undefined ? <ToPlugins /> : null
          // Its labels are in its catalogs, which come a moment after it loads: the form waits
          // for them, so that it never shows a key for a word.
          const worded = tab.fields.every(
            (field) => hasText(field.label) && (field.help === undefined || hasText(field.help)),
          )
          if (!worded) return <FormSkeleton />
          return (
            <PluginForm key={tab.plugin} tab={tab}>
              <Files tab={tab} />
            </PluginForm>
          )
        }}
      </AsyncContent>
      {Section === undefined ? null : (
        <PluginBoundary plugin={id}>
          <Section plugin={id} />
        </PluginBoundary>
      )}
    </SettingsFrame>
  )
}

export default PluginSettingsTab
