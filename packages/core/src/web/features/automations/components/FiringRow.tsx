import { ClockMessages, type Firing, lateText, targetKey } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, RelativeTime, Row, StatusBadge } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { ArrowRight, Play, Radio } from "lucide-react"
import type { ReactNode } from "react"
import { launch, TargetChip } from "../../catalog/index.ts"
import { AutomationsWebMessages } from "../messages.ts"
import { firingStatusKey, isMine, needsLaunch } from "../model/rules.ts"
import { FIRING_LOOKS } from "./looks.ts"
import type { AutomationWords } from "./useAutomationWords.ts"

/** The `label` prop of a `TargetChip`, there only once the target's label is read. */
const optionalLabel = (label: string | undefined) => (label === undefined ? {} : { label })

/**
 * Why a firing did what it did: its note, and, for a due time of a rule that starts at a time that
 * ran late, why it was late and how many earlier ones it stands for (a due time too late to run says
 * so in its note already).
 */
const firingDetailsOf = (firing: Firing): ReactNode => {
  const due = firing.due
  const late =
    due === undefined || firing.status !== "launched"
      ? null
      : lateText({ dueAt: due.at, lateMinutes: due.lateMinutes, why: due.why, run: true })
  const missed = due === undefined || due.missed === 0 ? null : due.missed
  if (firing.note === null && late === null && missed === null) return undefined
  return (
    <span className="flex flex-col gap-0.5">
      {firing.note === null ? null : <TextView text={firing.note} />}
      {late === null ? null : <TextView text={late} />}
      {missed === null ? null : <TextView text={ClockMessages.text("missed", { count: missed })} />}
    </span>
  )
}

/** The page of a run. */
export const runRoute = (run: string) => `/runs/${encodeURIComponent(run)}`

/**
 * One firing: the rule it came of, the event and its target, what came of it and why, and when.
 * Once it launched a run (or a run already there made it skip), a link to that run, where it
 * waits for my go-ahead when it does; skipped because its plan needs me, "Open launch" opens the
 * launch of its action on its target, for me to finish.
 */
export const FiringRow = ({
  firing,
  words,
  labels,
}: {
  readonly firing: Firing
  readonly words: AutomationWords
  /** The labels of the targets read, by `targetKey` (`useTargetLabels`). */
  readonly labels: ReadonlyMap<string, string>
}) => {
  const t = useT(AutomationsWebMessages)
  const look = FIRING_LOOKS[firing.status]
  const event = words.event(firing.event.name)

  const onOpenLaunch = () =>
    launch({
      targets: firing.target === null ? [] : [{ kind: firing.target.kind, id: firing.target.id }],
      subject: firing.subject,
    })

  return (
    <Row
      leading={<Radio aria-hidden className="size-4 text-tertiary" />}
      title={firing.ruleName}
      titleHint={firing.ruleName}
      badges={
        <StatusBadge
          tone={look.tone}
          icon={look.icon}
          label={t(firingStatusKey(firing.status))}
          spinning={firing.status === "launching"}
        />
      }
      meta={[
        event === null ? (
          <span key="on" className="font-mono text-mono-sm">
            {firing.event.name}
          </span>
        ) : (
          <span key="on" title={firing.event.name}>
            {t("firing.on", { event })}
          </span>
        ),
        ...(firing.target === null
          ? []
          : [
              <TargetChip
                key="target"
                target={firing.target}
                {...optionalLabel(labels.get(targetKey(firing.target)))}
              />,
            ]),
        ...(isMine(firing)
          ? []
          : [<span key="by">{t("firing.by", { owner: words.owner(firing.owner) })}</span>]),
        ...(firing.released === true ? [<span key="released">{t("firing.released")}</span>] : []),
        ...(firing.gathered === undefined
          ? []
          : [<span key="gathered">{t("firing.gathered", { count: firing.gathered })}</span>]),
        ...(firing.replaced === undefined || firing.replaced === 0
          ? []
          : [<span key="replaced">{t("firing.replaced", { count: firing.replaced })}</span>]),
      ]}
      details={firingDetailsOf(firing)}
      trailing={
        <span className="hidden w-24 text-right text-small whitespace-nowrap text-secondary sm:inline">
          <RelativeTime at={firing.settledAt} />
        </span>
      }
      chevron={false}
      controls={
        firing.run !== null ? (
          <Button variant="ghost" size="sm" icon={ArrowRight} href={hrefOf(runRoute(firing.run))}>
            {t("firing.seeRun")}
          </Button>
        ) : needsLaunch(firing) ? (
          <Button
            variant="secondary"
            size="sm"
            icon={Play}
            aria-label={t("firing.openLaunchNamed", { rule: firing.ruleName })}
            onClick={onOpenLaunch}
          >
            {t("firing.openLaunch")}
          </Button>
        ) : undefined
      }
    />
  )
}
