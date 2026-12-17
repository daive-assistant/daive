import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { IssueList } from "@daive/sdk/ui"
import type { ReactNode } from "react"
import { AgentMessages } from "../../../messages.ts"

/** The class of a dashed box saying a list is empty, inside a section. */
export const EMPTY_BOX =
  "rounded-xl border border-dashed border-strong px-4 py-3 text-body text-secondary"

/** The issues of a field, under it, each with its mark. */
export const Issues = ({
  issues,
  id,
}: {
  readonly issues: ReadonlyArray<Issue> | undefined
  readonly id?: string
}) =>
  issues === undefined || issues.length === 0 ? null : (
    <IssueList id={id} issues={issues.map((issue) => <TextView text={issueText(issue)} />)} />
  )

/** The code of the issue of a file that does not read as an agent; its reason is the parser's. */
const UNREADABLE = `${AgentMessages.namespace}.issue.unreadable`

/**
 * The issues of a file on its page: one that does not read as an agent says so in my words, the
 * parser's own apart, in mono (they are technical).
 */
export const FileIssues = ({ issues }: { readonly issues: ReadonlyArray<Issue> }) => {
  const t = useT(AgentMessages)
  const unreadable = issues.filter((issue) => issue.code === UNREADABLE)
  const others = issues.filter((issue) => issue.code !== UNREADABLE)
  return (
    <div className="flex flex-col gap-1.5">
      {unreadable.map((issue, index) => {
        const reason = issue.params?.reason
        return (
          <div key={index} className="flex flex-col gap-0.5">
            <p className="text-small font-medium text-danger">{t("list.unreadable")}</p>
            {typeof reason === "string" && reason !== "" ? (
              <p className="font-mono text-[12px] break-words text-secondary">{reason}</p>
            ) : null}
          </div>
        )
      })}
      <Issues issues={others} />
    </div>
  )
}

/** A small grey line under a field. */
export const Hint = ({ children, id }: { readonly children: ReactNode; readonly id?: string }) => (
  <p id={id} className="text-small text-secondary">
    {children}
  </p>
)

/** A field of the editor, marked for "scroll to the first issue". */
export const Anchor = ({
  field,
  children,
  className,
}: {
  readonly field: string
  readonly children: ReactNode
  readonly className?: string
}) => (
  <div
    data-field={field}
    className={className === undefined ? "scroll-mt-6" : `scroll-mt-6 ${className}`}
  >
    {children}
  </div>
)

/** `{{ name }}` as a chip, violet when declared, red when not. */
export const PlaceholderChip = ({
  name,
  tone = "violet",
}: {
  readonly name: string
  readonly tone?: "violet" | "red"
}) => (
  <span
    className={
      tone === "violet"
        ? "inline-flex rounded-md bg-tint-violet px-1.5 py-px font-mono text-[12px] text-tint-violet-fg ring-1 ring-tint-violet-line ring-inset"
        : "inline-flex rounded-md bg-danger-soft px-1.5 py-px font-mono text-[12px] text-danger ring-1 ring-danger-line ring-inset"
    }
  >{`{{ ${name} }}`}</span>
)

/** Signal bars, as many filled as the level of effort. */
export const EffortBars = ({ level }: { readonly level: number }) => (
  <span className="flex h-3.5 items-end gap-[2px]" aria-hidden>
    {[1, 2, 3, 4, 5].map((bar) => (
      <span
        key={bar}
        style={{ height: `${bar * 20}%` }}
        className={
          bar > level
            ? "w-[3px] rounded-full bg-default"
            : "w-[3px] rounded-full bg-neutral-dot group-data-[state=checked]/card:bg-accent"
        }
      />
    ))}
  </span>
)
