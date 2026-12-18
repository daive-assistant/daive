import { useT } from "@daive/sdk/i18n/react"
import { CircleCheck, CircleDashed, CircleX, LoaderCircle, TimerReset } from "lucide-react"
import { SessionsWebMessages } from "../../messages.ts"
import type { TurnStatus } from "../../model/turnsModel.ts"

const LABELS = {
  running: "turnRunning",
  paused: "turnPaused",
  done: "turnDone",
  failed: "turnFailed",
  unfinished: "turnUnfinished",
} as const

/** How a turn went: a violet spinner, a timer for a wait on Claude's limit, an emerald check, a red cross, a dashed circle. */
export const TurnStatusIcon = ({ status }: { readonly status: TurnStatus }) => {
  const t = useT(SessionsWebMessages)
  const label = t(LABELS[status])
  const className = "size-3.5 shrink-0"
  return (
    <span title={label} className="inline-flex shrink-0">
      {status === "running" ? (
        <LoaderCircle
          aria-hidden
          className={`${className} animate-spin text-working-dot motion-reduce:animate-none`}
        />
      ) : status === "paused" ? (
        <TimerReset aria-hidden className={`${className} text-tertiary`} />
      ) : status === "done" ? (
        <CircleCheck aria-hidden className={`${className} text-success-dot`} />
      ) : status === "failed" ? (
        <CircleX aria-hidden className={`${className} text-danger-dot`} />
      ) : (
        <CircleDashed aria-hidden className={`${className} text-tertiary`} />
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}
