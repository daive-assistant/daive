import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { MessagesSquare, Play, Puzzle, Radar, Tag } from "lucide-react"
import type { EventKind } from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import type { EventPickerGroup } from "../ui/index.ts"
import { useTargetKindIcon } from "./BindingsEditor.tsx"
import { catalogValueAtom } from "./catalog.ts"
import { pluginsAtom } from "./core.ts"
import {
  type EventKindSource,
  type EventTypeWord,
  eventFieldsOf,
  eventGroupsOf,
  eventSourceOf,
} from "./eventGroups.ts"
import { SdkWebMessages } from "./messages.ts"
import type { IconComponent } from "./plugin.ts"

/** A field's type in words ("text", "a choice"). */
export const useEventTypeWords = (): ((type: EventTypeWord) => string) => {
  const t = useT(SdkWebMessages)
  return (type) => t(`events.type.${type}`)
}

/** The words of a group: its target kind's plural, its plugin's name, or Daive's own. */
export const useEventSourceLabel = (): ((source: EventKindSource) => string) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const plugins = useAtomValue(pluginsAtom)
  return (source) => {
    switch (source._tag) {
      case "Target": {
        const info = catalog?.targetKinds.find((one) => one.kind === source.kind)
        return info === undefined ? source.kind : text(info.plural)
      }
      case "Plugin": {
        const plugin = AsyncResult.isSuccess(plugins)
          ? plugins.value.find((one) => one.manifest.id === source.plugin)
          : undefined
        return plugin?.manifest.name ?? source.plugin
      }
      case "Runs":
        return t("events.group.runs")
      case "Sessions":
        return t("events.group.sessions")
      case "Daive":
        return t("events.group.daive")
      case "Custom":
        return t("events.group.custom")
    }
  }
}

/** The icon of a group of the picker. */
const useSourceIcon = (): ((source: EventKindSource) => IconComponent) => {
  const kindIcon = useTargetKindIcon()
  return (source) => {
    switch (source._tag) {
      case "Target":
        return kindIcon(source.kind)
      case "Plugin":
        return Puzzle
      case "Runs":
        return Play
      case "Sessions":
        return MessagesSquare
      case "Custom":
        return Tag
      case "Daive":
        return Radar
    }
  }
}

/**
 * The groups of the event picker (`EventPicker` of `@daive/sdk/ui`), from the kinds
 * Daive knows (`eventKindsAtom`; `null` while read): each kind by its label and the fields of its
 * data, never its dotted name nor its description (written for models, in English).
 */
export const useEventGroups = (
  kinds: ReadonlyArray<EventKind> | null,
): ReadonlyArray<EventPickerGroup> => {
  const text = useText()
  const typeWords = useEventTypeWords()
  const sourceLabel = useEventSourceLabel()
  const sourceIcon = useSourceIcon()
  return eventGroupsOf(kinds ?? []).map((group) => ({
    id: group.id,
    label: sourceLabel(group.source),
    icon: sourceIcon(group.source),
    kinds: group.kinds.map((kind) => ({
      value: kind.name,
      label: text(kind.label),
      fields: eventFieldsOf(kind).map((field) => ({
        name: field.name,
        type: typeWords(field.type),
      })),
    })),
  }))
}

/** An event in words: its kind's label, where it comes from, and the kind itself. */
export interface EventWords {
  readonly label: string
  readonly source: string
  readonly kind: EventKind
}

/**
 * An event in words, by its full name: its kind's label, and where it comes from ("Ready for
 * review", "Merge requests"). `null` for a kind Daive does not know now (or while the kinds are read).
 */
export const useEventWords = (
  kinds: ReadonlyArray<EventKind> | null,
): ((name: string) => EventWords | null) => {
  const text = useText()
  const sourceLabel = useEventSourceLabel()
  return (name) => {
    const kind = kinds?.find((one) => one.name === name)
    return kind === undefined
      ? null
      : { label: text(kind.label), source: sourceLabel(eventSourceOf(kind)), kind }
  }
}
