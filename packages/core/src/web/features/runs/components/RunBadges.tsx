import type { RunLimit, RunSummary } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { StatusBadge } from "@daive/sdk/ui"
import { CircleCheck, FlaskConical, Gauge, OctagonX, Quote } from "lucide-react"
import { RunsWebMessages } from "../messages.ts"

/** How a kind's process ended: `code 0` as a success, any other code or a signal as a failure. */
export const ExitBadge = ({ exit }: { readonly exit: NonNullable<RunSummary["exit"]> }) => {
  const t = useT(RunsWebMessages)
  const ok = exit.code === 0
  return (
    <StatusBadge
      tone={ok ? "success" : "danger"}
      icon={ok ? CircleCheck : OctagonX}
      label={
        exit.code !== null
          ? t("exitCode", { code: exit.code })
          : t("exitSignal", { signal: exit.signal ?? "?" })
      }
      hint={t("exit")}
    />
  )
}

/** A limit stopped the answer: Claude's turns, the cost, the duration or the steps. */
export const LimitBadge = ({ limit }: { readonly limit: RunLimit }) => {
  const t = useT(RunsWebMessages)
  return (
    <StatusBadge
      tone="waiting"
      icon={Gauge}
      label={t(`limitReached.${limit}`)}
      hint={t(`limitHint.${limit}`)}
    />
  )
}

/** The run read text written by people outside: every write it asks for says so. */
export const ReadOutsideBadge = () => {
  const t = useT(RunsWebMessages)
  return (
    <StatusBadge tone="neutral" icon={Quote} label={t("readOutside")} hint={t("readOutsideHint")} />
  )
}

/** A dry run: what it would have written through Daive was held. Never read as a real one. */
export const DryRunBadge = () => {
  const t = useT(RunsWebMessages)
  return <StatusBadge tone="info" icon={FlaskConical} label={t("dryRun")} hint={t("dryRunHint")} />
}
