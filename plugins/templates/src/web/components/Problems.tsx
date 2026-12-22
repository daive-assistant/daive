import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { CircleX } from "lucide-react"
import type { ReactNode } from "react"
import { TemplatesMessages } from "../../messages.ts"
import type { Problem } from "../../shared/rpcs.ts"
import { isTemplatePath, TEMPLATE_FILE } from "../../shared/template.ts"

/** Something to fix: what, and where a click leads. */
export interface Fix {
  readonly path: string
  readonly line: number | null
  readonly column: number | null
  readonly words: ReactNode
}

/** An issue is at a file (`src/index.md`), at a place in one (`src/index.md:4:1`), or in the description. */
export const fixOfIssue = (issue: Issue): Fix => {
  const [, path = issue.at ?? "", line, column] = /^(.+):(\d+):(\d+)$/.exec(issue.at ?? "") ?? []
  return {
    path: isTemplatePath(path) ? path : TEMPLATE_FILE,
    line: line === undefined ? null : Number(line),
    column: column === undefined ? null : Number(column),
    words: <TextView text={issueText(issue)} />,
  }
}

export const fixOfProblem = (problem: Problem, view: string): Fix => ({
  path: problem.file ?? view,
  line: problem.line,
  column: problem.column,
  words: problem.message,
})

/** What is wrong with the template, under its code: each leads to its line. */
export const Problems = ({
  fixes,
  onGo,
}: {
  readonly fixes: ReadonlyArray<Fix>
  readonly onGo: (fix: Fix) => void
}) => {
  const t = useT(TemplatesMessages)
  if (fixes.length === 0) return null
  return (
    <section
      aria-label={t("problems.title", { count: fixes.length })}
      className="flex max-h-44 shrink-0 flex-col border-t border-danger-line bg-raised"
      data-testid="template-problems"
    >
      <h3 className="flex shrink-0 items-center gap-1.5 bg-danger-soft px-3 py-1.5 text-small font-medium text-danger">
        <CircleX aria-hidden className="size-3.5" />
        {t("problems.title", { count: fixes.length })}
      </h3>
      <ul className="min-h-0 overflow-y-auto p-1">
        {fixes.map((fix, index) => (
          <li key={index}>
            <button
              type="button"
              onClick={() => onGo(fix)}
              className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span className="text-small break-words text-primary">{fix.words}</span>
              <span className="font-mono text-mono-sm text-tertiary">
                {fix.line === null
                  ? fix.path
                  : t("problems.where", { file: fix.path, line: fix.line })}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
