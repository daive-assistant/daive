import { plainLine, runReportOf } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { runAtom, runMarkOf, StateMark } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight } from "lucide-react"
import { useId, useState } from "react"
import { RunsWebMessages } from "../../../runs/index.ts"

/** The state of the run `id` as an icon, while it is still kept. */
const RunMark = ({ id }: { readonly id: string }) => {
  const result = useAtomValue(runAtom(id))
  if (!AsyncResult.isSuccess(result)) return null
  return <StateMark {...runMarkOf(result.value)} size="sm" iconOnly />
}

/**
 * The line of a report Daive sent Claude (`runs` letter): which runs ended, each state read from
 * the run itself, and « Claude goes on ». It is never drawn as a message of mine; it unfolds on
 * what Claude read, word for word.
 */
export const RunReportLine = ({ text }: { readonly text: string }) => {
  const t = useT(RunsWebMessages)
  const [open, setOpen] = useState(false)
  const body = useId()
  const runs = runReportOf(text)?.report.runs ?? []
  const [only] = runs
  const title =
    runs.length === 1 && only !== undefined
      ? t("card.ended", { label: plainLine(only.label) })
      : t("card.endedMany", { count: runs.length })
  return (
    <div className="flex flex-col gap-1" data-run-report={runs.map((run) => run.id).join(" ")}>
      <p className="flex items-center gap-2 text-small text-secondary">
        <span aria-hidden className="h-px flex-1 bg-border" />
        {runs.map((run) => (
          <RunMark key={run.id} id={run.id} />
        ))}
        <span className="min-w-0 truncate">{title}</span>
        <span aria-hidden className="h-px flex-1 bg-border" />
        <Button
          size="sm"
          variant="ghost"
          icon={ChevronRight}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? t("card.unread") : t("card.read")}
        </Button>
      </p>
      {open ? (
        <pre
          id={body}
          className="max-h-80 overflow-auto rounded-md bg-sunken p-3 text-small text-secondary break-words whitespace-pre-wrap"
        >
          {text}
        </pre>
      ) : null}
    </div>
  )
}
