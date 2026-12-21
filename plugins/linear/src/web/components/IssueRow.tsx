import { TextView } from "@daive/sdk/i18n/react"
import { Row } from "@daive/sdk/ui"
import { ActivityBadge, NextStepButton, TargetLinks } from "@daive/sdk/web"
import type { IssueItem } from "../../shared/model.ts"
import { ISSUE_KIND } from "../../shared/model.ts"
import { DriftChip } from "./DriftNote.tsx"
import { Labels, Priority, StateLabel } from "./looks.tsx"

/**
 * One issue of the list: its priority, key and title, its labels, its state in Linear, the work
 * linked to it (a merge request, never another issue), what happens to it here (`Asks a question`,
 * `!57 is ready to merge`, `by ENG-40`, `No description`) and its next action when it is ready.
 * Its link opens its page beside the list; `current` while that page shows.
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
  const { issue } = item
  const target = { kind: ISSUE_KIND, id: issue.id }
  return (
    <Row
      href={href}
      current={current}
      leading={<Priority priority={issue.priority} />}
      title={issue.title}
      badges={
        <span className="inline-flex flex-wrap items-center gap-1" data-issue={issue.id}>
          <Labels labels={issue.labels} />
          <TargetLinks target={target} exceptKinds={[ISSUE_KIND]} />
        </span>
      }
      meta={[
        issue.key,
        ...(issue.assignee === null ? [] : [issue.assignee.name]),
        <TextView key="why" text={item.why} />,
      ]}
      trailing={
        <span className="inline-flex items-center gap-2">
          {item.drift === null ? null : <DriftChip />}
          <ActivityBadge target={target} />
          <StateLabel state={issue.state} />
        </span>
      }
      actions={item.step === "ready" ? <NextStepButton target={target} /> : undefined}
    />
  )
}
