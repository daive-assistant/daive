import { useT } from "@daive/sdk/i18n/react"
import { Row } from "@daive/sdk/ui"
import { LinearMessages } from "../../messages.ts"
import type { IssueItem } from "../../shared/model.ts"
import { Labels, Priority, StateLabel } from "./looks.tsx"

/**
 * One issue of the list: its priority, key and title, its labels, its state in Linear, and what
 * holds it (`by ENG-40`, `No description`). Its link opens it in Linear until its page here comes.
 */
export const IssueRow = ({ item }: { readonly item: IssueItem }) => {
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
      href={issue.url}
      chevron="external"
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
