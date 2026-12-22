import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Button, Popover } from "@daive/sdk/ui"
import { CircleCheck, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"

/** « Ready to launch », or how many problems the draft has, each leading to its card. */
export const IssuesMenu = ({
  issues,
  ready,
  onPick,
}: {
  /** Every problem, with the card it is about. */
  readonly issues: ReadonlyArray<{
    readonly issue: Issue
    readonly card: string
    readonly title: string
  }>
  /** `false`: nothing to launch yet (no step), and nothing wrong either. */
  readonly ready: boolean
  readonly onPick: (card: string) => void
}) => {
  const t = useT(WorkflowsMessages)
  const [open, setOpen] = useState(false)
  if (issues.length === 0) {
    return ready ? (
      <Badge tone="success" icon={CircleCheck}>
        {t("editor.ready")}
      </Badge>
    ) : null
  }
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      aria-label={t("editor.problems")}
      className="w-96"
      trigger={
        <Button variant="ghost" size="sm" icon={TriangleAlert} className="text-danger!">
          {t("list.problems", { count: issues.length })}
        </Button>
      }
    >
      <ul className="flex max-h-80 flex-col overflow-y-auto">
        {issues.map(({ issue, card, title }, index) => (
          <li key={index}>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onPick(card)
              }}
              className="flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span className="text-body text-primary">
                <TextView text={issueText(issue)} />
              </span>
              <span className="truncate font-mono text-mono-sm text-tertiary">{title}</span>
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  )
}
