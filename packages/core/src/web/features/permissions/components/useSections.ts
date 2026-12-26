import type { PermissionGroup } from "@daive/sdk/contracts"
import { useHasText, useT, useText } from "@daive/sdk/i18n/react"
import { automationsAtom, catalogValueAtom, pluginsAtom, usePluginName } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { pluginSettingsAtom, preferencesAtom } from "../../settings/index.ts"
import { PermissionsWebMessages } from "../messages.ts"
import {
  modeActsAlone,
  type PermissionRow,
  type PermissionSection,
  ruleRows,
  sectionOfGroup,
  settingRows,
} from "../model/sections.ts"

/**
 * Every section of the page, in its order: Claude, the plugins, what each book of a plugin holds, the
 * automations, the books of the core, then what is read. What is still being read, or whose words
 * are on their way (a plugin's catalogs come a moment after it loads), joins when it is there.
 */
export const useSections = (
  groups: ReadonlyArray<PermissionGroup>,
): ReadonlyArray<PermissionSection> => {
  const t = useT(PermissionsWebMessages)
  const show = useText()
  const hasText = useHasText()
  const pluginName = usePluginName()
  const words = { show, pluginName }
  const preferences = useAtomValue(preferencesAtom)
  const settings = useAtomValue(pluginSettingsAtom)
  const plugins = useAtomValue(pluginsAtom)
  const automations = useAtomValue(automationsAtom)
  const catalog = useAtomValue(catalogValueAtom)

  const fixed = (
    key: string,
    title: string,
    help: string,
    body: PermissionRow["body"],
    alone = false,
  ): PermissionRow => ({ key, title, words: `${title} ${help}`, alone, review: false, body })

  const writes = (catalog?.operations ?? []).filter((one) => one.effect === "write")
  const operated = [...new Set(writes.map((one) => one.plugin))]
  const mode = AsyncResult.isSuccess(preferences) ? preferences.value.sessions.permissionMode : null
  const tabs = AsyncResult.isSuccess(settings)
    ? settings.value.filter((tab) => tab.fields.every((one) => hasText(one.label)))
    : []
  const reading = AsyncResult.isSuccess(plugins)
    ? plugins.value.filter(
        ({ manifest, state }) => state === "active" && (manifest.reads ?? []).length > 0,
      )
    : []
  const books = groups
    .filter((group) => hasText(group.label))
    .map((group) => sectionOfGroup(group, words))
    .toSorted((a, b) => a.title.localeCompare(b.title))

  return [
    {
      id: "claude",
      title: t("claude"),
      help: t("claude.help"),
      quiet: 0,
      rows: [
        fixed("mode", t("mode"), t("mode.help"), { kind: "mode" }, modeActsAlone(mode)),
        fixed("rules", t("rules"), t("rules.unread"), { kind: "claudeRules" }),
        ...(writes.length === 0
          ? []
          : [
              fixed("operations", t("operations"), writes.map((one) => show(one.label)).join(" "), {
                kind: "operations",
                count: writes.length,
                plugins: operated,
              }),
            ]),
      ],
    },
    {
      id: "plugins",
      title: t("plugins"),
      help: t("plugins.help"),
      quiet: 0,
      rows: settingRows(tabs, words),
    },
    ...books.filter((one) => one.plugin !== undefined),
    {
      id: "automations",
      title: t("rulesAlone"),
      help: t("rulesAlone.help"),
      quiet: 0,
      rows: ruleRows(
        AsyncResult.isSuccess(automations) ? automations.value.rules : [],
        catalog,
        words,
      ),
    },
    ...books.filter((one) => one.plugin === undefined),
    {
      id: "data",
      title: t("data"),
      help: t("data.help"),
      quiet: 0,
      rows: [
        fixed("secrets", t("secrets"), t("secrets.help"), { kind: "secrets" }),
        ...reading.map(({ manifest }) =>
          fixed(manifest.id, manifest.name, "", {
            kind: "reads",
            plugin: manifest.id,
            reads: manifest.reads ?? [],
          }),
        ),
      ],
    },
  ]
}
