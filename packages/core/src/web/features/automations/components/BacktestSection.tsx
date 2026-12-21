import { type BacktestMoment, type LabelledRef, targetKey } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Badge, Banner, Button, Card, SkeletonText, toast, useNow } from "@daive/sdk/ui"
import { causeTextOf, navigate } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert, FlaskConical, History, PauseCircle } from "lucide-react"
import { useEffect, useState } from "react"
import { TargetChip, useTargets } from "../../catalog/index.ts"
import { backtestAtom, dryRunOnAtom } from "../data/automations.ts"
import { AutomationsWebMessages } from "../messages.ts"
import { type Editing, replaySpecOf } from "../model/editor.ts"
import { targetLabelsOf } from "../model/rules.ts"
import { runRoute } from "./FiringRow.tsx"
import type { AutomationWords } from "./useAutomationWords.ts"

/** How long after the last change the replay is asked again. */
const REPLAY_AFTER_MS = 400

const DAY_MS = 86_400_000

/** The rule saved, as "Dry run on this" launches it: `null` while it is not saved as I see it. */
export interface SavedRule {
  readonly owner: string
  readonly id: string
  /** Why its dry run cannot be launched now ("Save it first"), `null` when it can. */
  readonly blocked: string | null
}

/**
 * "Last 7 days", under "How it starts" in the editor: what the rule as I write it would have done
 * on the events this machine kept, asked again `REPLAY_AFTER_MS` after I stop typing. Nothing is
 * launched to say it. Each moment has "Dry run on this", which runs the rule as saved on that past
 * event, a dry run of mine: greyed out, with why, until it is saved as I see it. A rule that starts
 * at a time shows nothing here.
 */
export const BacktestSection = ({
  editing,
  saved,
  words,
}: {
  readonly editing: Editing
  readonly saved: SavedRule | null
  readonly words: AutomationWords
}) => {
  const t = useT(AutomationsWebMessages)
  const spec = replaySpecOf(editing, saved?.id ?? null)
  const key = spec === null ? null : JSON.stringify(spec)
  const [asked, setAsked] = useState(key)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(key), REPLAY_AFTER_MS)
    return () => clearTimeout(timer)
  }, [key])
  if (editing.trigger === "schedule") return null
  return (
    <section aria-labelledby="automation-backtest" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 id="automation-backtest" className="flex items-center gap-2 font-medium text-primary">
          <History aria-hidden className="size-4 text-tertiary" />
          {t("backtest.title")}
        </h3>
        <p className="text-small text-secondary">{t("backtest.help")}</p>
      </div>
      {key === null ? (
        <p className="text-secondary">{t("backtest.noEvent")}</p>
      ) : asked === null ? (
        <Loading />
      ) : (
        <Replay specKey={asked} saved={saved} words={words} />
      )}
    </section>
  )
}

const Loading = () => {
  const t = useT(AutomationsWebMessages)
  return (
    <span role="status" aria-label={t("backtest.loading")}>
      <SkeletonText lines={3} />
    </span>
  )
}

/** The replay of one version of what I typed. */
const Replay = ({
  specKey,
  saved,
  words,
}: {
  readonly specKey: string
  readonly saved: SavedRule | null
  readonly words: AutomationWords
}) => {
  const t = useT(AutomationsWebMessages)
  const now = useNow()
  const result = useAtomValue(backtestAtom(specKey))
  const retry = useAtomRefresh(backtestAtom(specKey))
  const targets = AsyncResult.isSuccess(result)
    ? [
        ...result.value.targets.map((one) => one.target),
        ...result.value.moments.flatMap((one) => (one.target === null ? [] : [one.target])),
      ]
    : []
  const lookups = useTargets(uniqueRefs(targets))
  const labels = AsyncResult.isSuccess(lookups) ? targetLabelsOf(lookups.value) : new Map()
  const labelOf = (target: LabelledRef): string => labels.get(targetKey(target)) ?? target.label

  if (AsyncResult.isFailure(result)) {
    return (
      <Banner
        tone="danger"
        icon={CircleAlert}
        actions={
          <Button size="sm" variant="secondary" onClick={retry}>
            {t("backtest.retry")}
          </Button>
        }
      >
        {t("backtest.error")}
      </Banner>
    )
  }
  if (!AsyncResult.isSuccess(result)) return <Loading />
  const replay = result.value
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      <p className="text-primary tabular-nums">
        {t("backtest.started", { count: replay.started })}
        {replay.firstCap === null
          ? null
          : ` ${t("backtest.capped", { count: replay.capped, at: replay.firstCap })}`}
      </p>
      {replay.started === 0 && replay.capped === 0 ? (
        <p className="text-small text-secondary">{t("backtest.zeroHelp")}</p>
      ) : null}
      {replay.cut ? (
        <p className="text-small text-secondary">
          {t("backtest.cut", { days: Math.floor((now - replay.from) / DAY_MS) })}
        </p>
      ) : null}
      {replay.targets.length === 0 ? null : (
        <p className="text-small text-secondary">
          {t("backtest.most")}:{" "}
          {replay.targets
            .map((one) => t("backtest.times", { label: labelOf(one.target), count: one.count }))
            .join(" · ")}
        </p>
      )}
      {replay.moments.length === 0 ? null : (
        <Card padding="none">
          <ul aria-label={t("backtest.moments")} className="flex flex-col divide-y divide-subtle">
            {replay.moments.map((moment) => (
              <MomentRow
                key={moment.event}
                moment={moment}
                saved={saved}
                event={words.event(moment.name) ?? moment.name}
                label={moment.target === null ? undefined : labelOf(moment.target)}
              />
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

/** The targets once each, as the catalog reads their labels. */
const uniqueRefs = (targets: ReadonlyArray<LabelledRef>) => {
  const seen = new Map<string, { readonly kind: string; readonly id: string }>()
  for (const target of targets) {
    const key = targetKey(target)
    if (!seen.has(key)) seen.set(key, { kind: target.kind, id: target.id })
  }
  return [...seen.values()]
}

/** One event it would have fired on: when, what, on what, and "Dry run on this". */
const MomentRow = ({
  moment,
  saved,
  event,
  label,
}: {
  readonly moment: BacktestMoment
  readonly saved: SavedRule | null
  readonly event: string
  readonly label: string | undefined
}) => {
  const t = useT(AutomationsWebMessages)
  const f = useFormatters()
  const dryRunOn = useAtomSet(dryRunOnAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const blocked = saved === null ? t("backtest.saveFirst") : saved.blocked
  const onDryRun = async () => {
    if (saved === null || saved.blocked !== null || pending) return
    setPending(true)
    const exit = await dryRunOn({
      payload: { owner: saved.owner, rule: saved.id, event: moment.event },
    })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      toast({ tone: "success", title: t("backtest.dryRunStarted") })
      navigate(runRoute(exit.value.run))
    } else toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <span className="w-32 text-small whitespace-nowrap text-secondary tabular-nums">
        {f.dateTime(moment.at)}
      </span>
      <span className="min-w-0 flex-1 truncate text-primary" title={moment.name}>
        {event}
      </span>
      {moment.target === null ? null : (
        <TargetChip
          target={{ kind: moment.target.kind, id: moment.target.id }}
          {...(label === undefined ? {} : { label })}
        />
      )}
      {moment.capped ? (
        <Badge icon={PauseCircle} tone="neutral">
          {t("backtest.heldByCap")}
        </Badge>
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        icon={FlaskConical}
        pending={pending}
        aria-label={t("backtest.dryRunOnNamed", { event, at: moment.at })}
        {...(blocked === null ? {} : { disabledReason: blocked })}
        onClick={() => void onDryRun()}
      >
        {t("backtest.dryRunOn")}
      </Button>
    </li>
  )
}
