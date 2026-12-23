import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { DaiveLoader, TONE_DOT_TEXT, type Tone, useNow } from "@daive/sdk/ui"
import type { StageLook } from "@daive/sdk/web"
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  FileText,
  type LucideIcon,
  TriangleAlert,
} from "lucide-react"
import { NotionMessages } from "../../messages.ts"
import type { Group, NotionPage, PropertyValue } from "../../shared/index.ts"
import type { ListGroup } from "../model/list.ts"

/**
 * How Notion's statuses, pages and values look here: a shape and a word per group, never Notion's
 * own colors. The theme's tokens only.
 */

/** Each group its own shape, so that it is never told by color alone. */
export const GROUP_LOOKS: Readonly<
  Record<ListGroup, { readonly icon: LucideIcon; readonly tone: Tone }>
> = {
  drifted: { icon: TriangleAlert, tone: "warning" },
  doing: { icon: CircleDot, tone: "working" },
  todo: { icon: Circle, tone: "neutral" },
  none: { icon: CircleDashed, tone: "neutral" },
  done: { icon: CircleCheck, tone: "success" },
}

/** How each stage looks where the core draws it (a recommendation, a workspace's list). */
export const STAGE_LOOKS: Readonly<Record<Group, StageLook>> = {
  todo: { icon: Circle, tone: "neutral" },
  doing: { icon: CircleDot, tone: "info" },
  done: { icon: CircleCheck, tone: "ok" },
}

/** A status: the shape of its group and its own name; the group is said when the name is not it. */
export const StatusLabel = ({ page }: { readonly page: Pick<NotionPage, "status" | "group"> }) => {
  const t = useT(NotionMessages)
  if (page.status === null) return null
  const group = page.group ?? "none"
  const { icon: Icon, tone } = GROUP_LOOKS[group]
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" title={t(`group.${group}`)}>
      <Icon aria-hidden className={`size-3.5 shrink-0 ${TONE_DOT_TEXT[tone]}`} />
      <span className="truncate">{page.status}</span>
    </span>
  )
}

/** A page's own emoji, or a sheet: never an image, which would call Notion. */
export const PageIcon = ({ icon }: { readonly icon: string | null }) =>
  icon === null ? (
    <FileText aria-hidden className="size-4 shrink-0 text-tertiary" />
  ) : (
    <span aria-hidden className="w-4 shrink-0 text-center leading-none">
      {icon}
    </span>
  )

/** What works while I wait: the loader as an icon of the SDK's components. */
export const ReadingIcon = DaiveLoader

/** A page's title, or that it has none. */
export const useTitle = () => {
  const t = useT(NotionMessages)
  return (title: string | null): string =>
    title === null || title.trim() === "" ? t("page.untitled") : title
}

/** The words of a day or of a moment of Notion: `today`, `Dec 22`, `Dec 22, 2026, 2:02 PM`. */
export const useMoment = () => {
  const formatters = useFormatters()
  const now = useNow()
  return (value: string): string => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatters.day(value, now) || value
    const at = Date.parse(value)
    return Number.isNaN(at) ? value : formatters.dateTime(at)
  }
}

/** A property's value in words; `null` when it is empty. */
export const useValueWords = () => {
  const t = useT(NotionMessages)
  const formatters = useFormatters()
  const moment = useMoment()
  return (value: PropertyValue): string | null => {
    switch (value._tag) {
      case "Text":
      case "Other":
        return value.text.trim() === "" ? null : value.text
      case "Number":
        return value.number === null ? null : formatters.number(value.number)
      case "Checkbox":
        return value.checked ? t("value.yes") : t("value.no")
      case "Options":
        return value.options.length === 0 ? null : value.options.join(", ")
      case "Status":
        return value.name
      case "Date":
        if (value.start === null) return null
        return value.end === null
          ? moment(value.start)
          : t("value.range", { start: moment(value.start), end: moment(value.end) })
      case "People": {
        if (value.people.length === 0) return null
        const names = value.people.map((person) => person.name || t("page.someone"))
        return value.more ? t("value.more", { names: names.join(", ") }) : formatters.list(names)
      }
      case "Relation":
        return value.pages.length === 0 && !value.more
          ? null
          : t("value.pages", { count: value.pages.length })
    }
  }
}
