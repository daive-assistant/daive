import { useT, useText } from "@daive/sdk/i18n/react"
import { hrefOf, RunStatusIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Workflow } from "lucide-react"
import { runAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { runRoute } from "../model/runsModel.ts"

/**
 * The run that opened a session (`Session.run`), on the session's origin line: its status (icon,
 * its word in the tooltip) and its action's label, a link to its page. Until the run is read, or
 * when it cannot be, the link says only that a run opened it.
 */
export const RunOriginChip = ({ run }: { readonly run: string }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const result = useAtomValue(runAtom(run))
  const found = AsyncResult.isSuccess(result) ? result.value : null
  return (
    <a
      href={hrefOf(runRoute(run))}
      data-testid="session-run-origin"
      className="flex min-w-0 items-center gap-1 text-link hover:underline"
    >
      {found === null ? (
        <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      ) : (
        <RunStatusIcon
          status={found.status}
          abandoning={found.abandoning}
          forMe={found.waitingForMe}
        />
      )}
      <span className="truncate">
        {found === null ? t("origin") : t("originOf", { action: show(found.label) })}
      </span>
    </a>
  )
}
