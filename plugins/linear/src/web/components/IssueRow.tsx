import { useT } from "@daive/sdk/i18n/react"
import { Row } from "@daive/sdk/ui"
import { LinearMessages } from "../../messages.ts"
import type { IssueItem } from "../../shared/model.ts"
import { Labels, Priority, StateLabel } from "./looks.tsx"

/**
 * One issue of the list: its priority, key and title, its labels, its state in Linear, and what
 * holds it (`by ENG-40`, `No description`). Its link opens its page beside the list; `current`
 * while that page shows.
 */
export const IssueRow = ({
  item,
  href,
  current,
}: {
  readonly item: IssueItem
  readonly href: string
  readonly current: boolean
}) => {
  const t = useT(LinearMessages)
  const { issue } = item
  const why =
    item.stage === "blocked"
      ? t("row.blockedBy", { keys: item.blockedBy.join(", ") })
      : item.stage === "refine"
        ? t("row.noDescription")
        : null
  return (
    <Row
      href={href}
      current={current}
      leading={<Priority priority={issue.priority} />}
      title={issue.title}
      badges={<Labels labels={issue.labels} />}
      meta={[
        issue.key,
        ...(issue.assignee === null ? [] : [issue.assignee.name]),
        ...(why === null ? [] : [why]),
      ]}
      trailing={<StateLabel state={issue.state} />}
    />
  )
}
