import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { IconButton, RelativeTime, Row } from "@daive/sdk/ui"
import { ActionsMenu, ActivityBadge, NextStepButton } from "@daive/sdk/web"
import { ExternalLink, TriangleAlert, UserRound } from "lucide-react"
import { NotionMessages } from "../../messages.ts"
import { type FollowState, PAGE_KIND, type PageItem } from "../../shared/index.ts"
import { extraValuesOf, notionHref } from "../model/page.ts"
import { PageIcon, StatusLabel, useMoment, useTitle, useValueWords } from "./looks.tsx"

/**
 * A row of a database I follow: its icon and title with what Daive does on it, its key, its status,
 * who has it, when it is due and what else I chose to show. Beside it, the action offered at its
 * stage, the menu of its actions and its page in Notion. Nothing here writes to Notion.
 */
export const PageRow = ({
  item,
  state,
  href,
  current,
}: {
  readonly item: PageItem
  readonly state: FollowState
  readonly href: string
  readonly current: boolean
}) => {
  const t = useT(NotionMessages)
  const formatters = useFormatters()
  const titleOf = useTitle()
  const moment = useMoment()
  const words = useValueWords()
  const { page } = item
  const target = { kind: PAGE_KIND, id: page.id }
  const title = titleOf(page.title)
  const edited = Date.parse(page.editedAt)
  const extras = extraValuesOf(page, state).flatMap(({ property, value }) => {
    const said = words(value)
    return said === null ? [] : [{ id: property.id, name: property.name, said }]
  })
  return (
    <Row
      href={href}
      current={current}
      leading={<PageIcon icon={page.icon} />}
      title={title}
      titleHint={title}
      badges={<ActivityBadge target={target} />}
      meta={[
        page.key === null ? null : (
          <span key="key" data-keep className="shrink-0 font-mono text-mono-sm">
            {page.key}
          </span>
        ),
        // Among what is cut when the list is narrow: beside the title, it would cover it.
        item.drifted ? (
          <span key="drifted" className="inline-flex min-w-0 items-center gap-1 text-warning">
            <TriangleAlert aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{t("drift.chip")}</span>
          </span>
        ) : null,
        page.status === null ? null : <StatusLabel key="status" page={page} />,
        page.person === null ? null : (
          <span key="person" className="inline-flex min-w-0 items-center gap-1">
            <UserRound aria-hidden className="size-3 shrink-0 text-tertiary" />
            <span className="truncate">{page.person}</span>
          </span>
        ),
        page.due === null ? null : (
          <span key="due" data-keep className="shrink-0">
            {`${t("follow.due")} ${moment(page.due)}`}
          </span>
        ),
        ...extras.map((extra) => (
          <span key={extra.id} title={`${extra.name}: ${extra.said}`} className="truncate">
            <span className="sr-only">{`${extra.name}: `}</span>
            {extra.said}
          </span>
        )),
      ]}
      trailing={
        Number.isNaN(edited) ? undefined : (
          <span className="text-small text-tertiary" title={formatters.dateTime(edited)}>
            <RelativeTime at={edited} />
          </span>
        )
      }
      controls={
        <>
          <NextStepButton target={target} />
          <ActionsMenu targets={[target]} align="end" />
          <IconButton
            icon={ExternalLink}
            label={t("page.openInNotion")}
            href={notionHref(page)}
            target="_blank"
            variant="ghost"
            size="sm"
          />
        </>
      }
    />
  )
}
