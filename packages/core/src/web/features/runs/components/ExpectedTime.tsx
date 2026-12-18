import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { RunsWebMessages } from "../messages.ts"

/**
 * Around when a run of the queue ends or starts, always with « ≈ »: `no idea yet` without a usual
 * time to go by. `what` says which, in its tooltip and to a screen reader.
 */
export const ExpectedTime = ({
  at,
  what,
}: {
  readonly at: number | null
  readonly what: "ends" | "starts"
}) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const label = t(what === "ends" ? "queue.endsAround" : "queue.startsAround")
  if (at === null) {
    return <span className="text-small whitespace-nowrap text-tertiary">{t("queue.noIdea")}</span>
  }
  return (
    <Tooltip content={`${label} ${f.time(at)}`}>
      <span className="text-small whitespace-nowrap text-secondary tabular-nums">
        <span className="sr-only">{label} </span>
        {t("queue.around", { at })}
      </span>
    </Tooltip>
  )
}
