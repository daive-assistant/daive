import { type CatalogSnapshot, type Subject, subjectKey } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { catalogValueAtom, eventKindsValueAtom, pluginsAtom, useEventWords } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { AutomationsWebMessages } from "../messages.ts"
import type { ConditionWording } from "../model/rules.ts"

/** The words the page says rules and firings with: owners, events, actions, conditions. */
export interface AutomationWords {
  /** A plugin's name, the raw owner when Daive does not know it. */
  readonly owner: (owner: string) => string
  /** An event's label, `null` when Daive does not know its kind (or while the kinds are read). */
  readonly event: (name: string) => string | null
  /** The label of an action in the catalog, `null` when it is not there. */
  readonly subject: (subject: Subject) => string | null
  /** The label of a kind of action ("Agent"), its name when Daive does not know it. */
  readonly kind: (kind: string) => string
  readonly conditions: ConditionWording
  /** The ids of the active plugins, `null` while they are read: a plugin's pages open only then. */
  readonly activePlugins: ReadonlySet<string> | null
  /** Whether the runs of the kind of action `kind` can be dry runs (`ActionKindInfo.dryRuns`). */
  readonly dryRuns: (kind: string) => boolean
}

/** The words of the page, from the plugins, the kinds of event and the catalog, as each is read. */
export const useAutomationWords = (): AutomationWords => {
  const t = useT(AutomationsWebMessages)
  const f = useFormatters()
  const text = useText()
  const plugins = useAtomValue(pluginsAtom)
  const kinds = useAtomValue(eventKindsValueAtom)
  const catalog: CatalogSnapshot | null = useAtomValue(catalogValueAtom)
  const wordsOf = useEventWords(kinds)
  const owner = (id: string): string => {
    const plugin = AsyncResult.isSuccess(plugins)
      ? plugins.value.find((one) => one.manifest.id === id)
      : undefined
    return plugin?.manifest.name ?? id
  }
  const activePlugins = AsyncResult.isSuccess(plugins)
    ? new Set(plugins.value.filter((one) => one.state === "active").map((one) => one.manifest.id))
    : null
  const event = (name: string): string | null => wordsOf(name)?.label ?? null
  const subject = (wanted: Subject): string | null => {
    const key = subjectKey(wanted)
    const found = catalog?.launchables.find((one) => subjectKey(one.subject) === key)
    return found === undefined ? null : text(found.label)
  }
  const kind = (wanted: string): string => {
    const info = catalog?.actionKinds.find((one) => one.kind === wanted)
    return info === undefined ? wanted : text(info.label)
  }
  return {
    owner,
    event,
    subject,
    kind,
    conditions: {
      value: (value) =>
        typeof value === "string"
          ? t("condition.text", { value })
          : typeof value === "number"
            ? f.number(value)
            : t(value ? "condition.yes" : "condition.no"),
      condition: (field, value) => t("condition.is", { field, value }),
      all: (parts) => f.list(parts, "conjunction"),
      always: (conditions) => t("condition.always", { conditions }),
      on: (name, conditions) => t("condition.on", { event: name, conditions }),
      event: (name) => event(name) ?? t("event.unknown"),
    },
    activePlugins,
    dryRuns: (wanted) =>
      catalog?.actionKinds.some((one) => one.kind === wanted && one.dryRuns === true) === true,
  }
}
