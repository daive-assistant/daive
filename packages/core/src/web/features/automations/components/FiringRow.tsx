import { type Firing, targetKey } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, RelativeTime, Row, StatusBadge, toast } from "@daive/sdk/ui"
import { causeTextOf, hrefOf, navigate } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowRight, Play, Radio, X } from "lucide-react"
import { useState } from "react"
import { TargetChip } from "../../catalog/index.ts"
import { dismissFiringsAtom, runQueuedFiringAtom } from "../data/automations.ts"
import { AutomationsWebMessages } from "../messages.ts"
import { firingStatusKey, isDismissable, isMine } from "../model/rules.ts"
import { FIRING_LOOKS } from "./looks.ts"
import type { AutomationWords } from "./useAutomationWords.ts"

/** The `label` prop of a `TargetChip`, there only once the target's label is read. */
const optionalLabel = (label: string | undefined) => (label === undefined ? {} : { label })

/** The page of a run. */
export const runRoute = (run: string) => `/runs/${encodeURIComponent(run)}`

/**
 * One firing: the rule it came of, the event and its target, what came of it and why, and when.
 * Waiting for my go-ahead, "Run" launches it as a launch of mine and "Dismiss" drops it; once it
 * launched a run (or a run already there made it skip), a link to that run.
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
  const run = useAtomSet(runQueuedFiringAtom, { mode: "promiseExit" })
  const dismiss = useAtomSet(dismissFiringsAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<"run" | "dismiss" | null>(null)
  const look = FIRING_LOOKS[firing.status]
  const waiting = firing.status === "queued"
  const event = words.event(firing.event.name)

  const onRun = async () => {
    setPending("run")
    const exit = await run({ payload: { id: firing.id } })
    setPending(null)
    if (Exit.isSuccess(exit)) {
      const started = exit.value.run
      toast({
        tone: "success",
        title: t("firing.started", { rule: firing.ruleName }),
        action: { label: t("firing.seeRun"), onClick: () => navigate(runRoute(started)) },
      })
    } else toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }

  const onDismiss = async () => {
    setPending("dismiss")
    const exit = await dismiss({ payload: { ids: [firing.id] } })
    setPending(null)
    if (Exit.isFailure(exit))
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }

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
      tone={waiting ? "waiting" : undefined}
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
      ]}
      details={firing.note === null ? undefined : <TextView text={firing.note} />}
      trailing={
        <span className="hidden w-24 text-right text-small whitespace-nowrap text-secondary sm:inline">
          <RelativeTime at={waiting ? firing.at : firing.settledAt} />
        </span>
      }
      chevron={false}
      controls={
        waiting ? (
          <span className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              icon={X}
              pending={pending === "dismiss"}
              disabled={pending === "run"}
              disabledReason={isDismissable(firing) ? undefined : t("firing.dismissPlugin")}
              aria-label={t("firing.dismissNamed", { rule: firing.ruleName })}
              onClick={() => void onDismiss()}
            >
              {t("firing.dismiss")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Play}
              pending={pending === "run"}
              disabled={pending === "dismiss"}
              aria-label={t("firing.runNamed", { rule: firing.ruleName })}
              onClick={() => void onRun()}
            >
              {t("firing.run")}
            </Button>
          </span>
        ) : firing.run === null ? undefined : (
          <Button variant="ghost" size="sm" icon={ArrowRight} href={hrefOf(runRoute(firing.run))}>
            {t("firing.seeRun")}
          </Button>
        )
      }
    />
  )
}
