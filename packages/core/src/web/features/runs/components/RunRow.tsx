import { type RunSummary, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Duration, KindIcon, RelativeTime, Row } from "@daive/sdk/ui"
import {
  CheckMark,
  checkMarkOf,
  hrefOf,
  ReceiptMark,
  receiptMarkOf,
  runMarkOf,
  StateMark,
  useSubjectLook,
  VerdictBadge,
} from "@daive/sdk/web"
import { Folder } from "lucide-react"
import { TargetChip } from "../../catalog/index.ts"
import { RunsWebMessages } from "../messages.ts"
import { durationOf, runRoute } from "../model/runsModel.ts"
import { DryRunBadge, ExitBadge, LimitBadge, ReadOutsideBadge } from "./RunBadges.tsx"
import { useKindWord } from "./useKindWord.ts"

/**
 * A run as a row: its status icon first (its word in the tooltip), its action, its verdict; a meta
 * line with its kind's tile and word, its first target as a chip, its workspace and branch, who
 * launched it when not me; its error; when and how long. A run that waits for me is the current
 * row.
 */
export const RunRow = ({
  run,
  now,
  showKind = true,
  step,
}: {
  readonly run: RunSummary
  readonly now: number
  /** The kind's tile and word, left out where every row is of one kind (a kind's recent runs). */
  readonly showKind?: boolean
  /** In a step tree: the step's name, said instead of who launched it. */
  readonly step?: boolean
}) => {
  const t = useT(RunsWebMessages)
  const look = useSubjectLook()(run.subject)
  const kind = useKindWord()(run.subject)
  const duration = durationOf(run, now)
  const checkout = run.placement.checkout
  const [first, ...more] = Object.values(run.targets).flat()
  // A run I paused is not in trouble: its reason is said plainly.
  const failed = (run.status === "failed" || run.status === "interrupted") && !run.paused
  const by = run.launchedBy
  // Its checks ran: their mark alone says what Daive found, never beside the receipt's.
  const checkedRun = run.checked !== null
  return (
    <Row
      href={hrefOf(runRoute(run.id))}
      leading={<StateMark {...runMarkOf(run)} iconOnly />}
      title={<TextView text={run.label} />}
      badges={
        run.result === null &&
        run.exit === null &&
        run.limit === null &&
        (checkedRun ? checkMarkOf(run.checked) === null : receiptMarkOf(run.receipt) === null) &&
        !run.readOutside &&
        run.shadow !== true ? undefined : (
          <>
            {run.shadow === true ? <DryRunBadge /> : null}
            {run.result === null ? null : (
              <VerdictBadge verdict={run.result.verdict} byClaude={run.sessions.length > 0} />
            )}
            {/* Beside what Claude declared, what Daive checked; without checks, what it saw:
                only an edit after the check, or a failed check. */}
            {checkedRun ? (
              <CheckMark checked={run.checked} />
            ) : (
              <ReceiptMark receipt={run.receipt} />
            )}
            {run.result !== null || run.exit === null ? null : <ExitBadge exit={run.exit} />}
            {run.limit === null ? null : <LimitBadge limit={run.limit} />}
            {run.readOutside ? <ReadOutsideBadge /> : null}
          </>
        )
      }
      meta={[
        showKind ? (
          <span key="kind" className="flex items-center gap-1.5">
            <KindIcon icon={look.icon} tint={look.tint} size={16} label={kind} />
            {kind}
          </span>
        ) : null,
        first === undefined ? null : (
          <span key="targets" className="flex items-center gap-1">
            <TargetChip target={{ kind: first.kind, id: first.id }} label={first.label} />
            {more.length === 0 ? null : (
              <span className="text-tertiary">{t("moreTargets", { n: more.length })}</span>
            )}
          </span>
        ),
        // On its workspace's own folder, the workspace is already its target: said once.
        first?.kind === WORKSPACE_KIND &&
        first.id === run.placement.workspace &&
        checkout?._tag === "Main" ? null : checkout === null ? (
          <span key="where">{t("noWorkspace")}</span>
        ) : (
          <span key="where" className="flex items-center gap-1">
            <Folder aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            {run.placement.workspace}
            {checkout._tag === "Main" ? null : (
              <span className="font-mono text-mono-sm"> · {checkout.branch}</span>
            )}
          </span>
        ),
        step === true && by._tag === "Run" ? (
          <span key="by" className="font-mono text-mono-sm">
            {t("stepName", { step: by.step })}
          </span>
        ) : by._tag === "Me" || (step === true && by._tag === "Run") ? null : (
          <span key="by">{t(`launchedBy.${by._tag}`)}</span>
        ),
      ]}
      details={
        run.error === null || !(failed || run.paused) ? undefined : (
          <span className={failed ? "text-danger" : "text-secondary"}>
            <TextView text={run.error} />
          </span>
        )
      }
      trailing={
        <span className="flex items-center gap-1.5 tabular-nums">
          <RelativeTime at={run.startedAt ?? run.createdAt} />
          {duration === null ? null : (
            <>
              <span aria-hidden className="text-disabled">
                ·
              </span>
              <Duration ms={duration} />
            </>
          )}
        </span>
      }
      current={run.waitingForMe}
      density="double"
    />
  )
}
