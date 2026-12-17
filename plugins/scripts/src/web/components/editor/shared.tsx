import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import type { ReactNode } from "react"
import type { Draft } from "../../model/draft.ts"

/** What every pane of the editor gets: the draft, how to change it, the issues of a field. */
export interface PaneProps {
  readonly draft: Draft
  readonly change: (update: (draft: Draft) => Draft) => void
  /** The sentences of the issues at `at`, when they are shown; `undefined` when none. */
  readonly errorAt: (at: string) => ReactNode
}

/** The sentences of `issues`, one a line. */
export const IssueLines = ({ issues }: { readonly issues: ReadonlyArray<Issue> }) =>
  issues.length === 1 ? (
    <TextView text={issueText(issues[0] as Issue)} />
  ) : (
    <span className="flex flex-col">
      {issues.map((issue, index) => (
        <span key={index}>
          <TextView text={issueText(issue)} />
        </span>
      ))}
    </span>
  )

/** A small heading inside a pane, with its actions on the right. */
export const PaneHeading = ({
  children,
  actions,
}: {
  readonly children: ReactNode
  readonly actions?: ReactNode
}) => (
  <div className="flex min-h-8 items-center justify-between gap-2">
    <h3 className="font-medium text-primary text-small">{children}</h3>
    {actions}
  </div>
)

/** The errors of a row, under it, one a line. */
export const RowErrors = ({ errors }: { readonly errors: ReadonlyArray<ReactNode> }) => {
  const shown = errors.filter((error) => error !== undefined && error !== null)
  return shown.length === 0 ? null : (
    <p className="text-small text-danger">
      {shown.map((error, index) => (
        <span key={index} className="block">
          {error}
        </span>
      ))}
    </p>
  )
}
