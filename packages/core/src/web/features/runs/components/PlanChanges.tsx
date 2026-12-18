import type { PlanChange } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { ArrowRight } from "lucide-react"
import { RunsWebMessages } from "../messages.ts"

/**
 * What changed in a run's plan since I confirmed it: one line per value, `what  before → after`,
 * as the server cut them (five lines, 60 characters a value).
 */
export const PlanChanges = ({ changes }: { readonly changes: ReadonlyArray<PlanChange> }) => {
  const t = useT(RunsWebMessages)
  if (changes.length === 0) return null
  return (
    <dl
      aria-label={t("queue.changes")}
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 font-mono text-mono-sm"
    >
      {changes.map((change) => (
        <div key={change.what} className="contents">
          <dt className="text-tertiary">{change.what}</dt>
          <dd className="flex min-w-0 items-center gap-1.5 text-secondary">
            <span className="min-w-0 truncate">{change.before}</span>
            <ArrowRight aria-label="→" className="size-3 shrink-0 text-tertiary" />
            <span className="min-w-0 truncate text-primary">{change.after}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
