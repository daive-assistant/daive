import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronDown, ChevronRight, CircleAlert, Eye, FlaskConical, Rocket } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  CORE_RULES_OWNER,
  DRY_RUNS_BEFORE_REVIEW,
  type DryRun,
  isRunUnderWay,
  type RuleView,
  ruleKeyOf,
} from "../contracts/index.ts"
import { useFormatters, useT } from "../i18n/react.tsx"
import {
  Badge,
  Banner,
  Button,
  Card,
  RelativeTime,
  Section,
  SkeletonText,
  toast,
} from "../ui/index.ts"
import { automationsAtom, ruleViewAtom } from "./automations.ts"
import { dryRunsAtom, dryRunsKeyOf, heldWritesAtom, seenDryRunsAtom } from "./dryRuns.ts"
import { GoLiveDialog, HeldWriteLine } from "./GoLiveDialog.tsx"
import { useShortcut } from "./host.tsx"
import { SdkWebMessages } from "./messages.ts"
import { RunStatusWord } from "./RunBadges.tsx"
import { hrefOf } from "./router.tsx"

/** How often the dry runs are read again while one of them is under way. */
const UNDER_WAY_EVERY_MS = 5_000

/** What one dry run held, read when its row opens. */
const HeldList = ({ run }: { readonly run: string }) => {
  const t = useT(SdkWebMessages)
  const result = useAtomValue(heldWritesAtom(run))
  const retry = useAtomRefresh(heldWritesAtom(run))
  if (AsyncResult.isFailure(result)) {
    return (
      <Banner
        tone="danger"
        icon={CircleAlert}
        actions={
          <Button size="sm" variant="secondary" onClick={retry}>
            {t("dryRuns.retry")}
          </Button>
        }
      >
        {t("dryRuns.heldError")}
      </Banner>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return (
      <span role="status" aria-label={t("dryRuns.loading")}>
        <SkeletonText lines={3} />
      </span>
    )
  }
  const { items, dropped } = result.value
  if (items.length === 0 && dropped === 0) {
    return <p className="text-secondary">{t("dryRuns.nothing")}</p>
  }
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <HeldWriteLine key={item.id} item={item} />
        ))}
      </ul>
      {dropped > 0 ? (
        <p className="text-small text-secondary">{t("dryRuns.more", { count: dropped })}</p>
      ) : null}
    </div>
  )
}

/** One dry run: when, on what, how it ended, what it held and cost; opened, what it held. */
const DryRunRow = ({
  dryRun,
  onOpened,
}: {
  readonly dryRun: DryRun
  /** Opened: I look at it. */
  readonly onOpened: (run: DryRun) => void
}) => {
  const t = useT(SdkWebMessages)
  const f = useFormatters()
  const [open, setOpen] = useState(false)
  const { run, held } = dryRun
  const targets = Object.values(run.targets)
    .flat()
    .map((ref) => ref.label)
    .join(", ")
  const when = f.dateTime(run.createdAt)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <li className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t(open ? "dryRuns.close" : "dryRuns.open", { when })}
        onClick={() => {
          if (!open) onOpened(dryRun)
          setOpen(!open)
        }}
        className="flex min-w-0 items-center gap-3 px-4 py-2.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Chevron aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span className="w-28 shrink-0 text-secondary">
          <RelativeTime at={run.createdAt} />
        </span>
        <span className="min-w-0 flex-1 truncate text-primary">{targets}</span>
        <RunStatusWord status={run.status} still />
        <span className="w-24 shrink-0 text-secondary tabular-nums">
          {t("dryRuns.heldCount", { count: held })}
        </span>
        <span className="w-16 shrink-0 text-right text-secondary tabular-nums">
          {run.usage === null ? "" : f.usd(run.usage.costUsd)}
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-2 px-11 pb-3">
          <HeldList run={run.id} />
          <a href={hrefOf(`/runs/${run.id}`)} className="text-small text-link hover:underline">
            {t("dryRuns.seeRun")}
          </a>
        </div>
      ) : null}
    </li>
  )
}

export interface DryRunsTabProps {
  /** Who saved the rule: a plugin's id, or `core` for one of mine. */
  readonly owner: string
  /** Its id in its owner. */
  readonly rule: string
  /** The words of the event it starts on next ("Commits pushed"); its name when absent, none for a clock's. */
  readonly eventLabel?: string | undefined
}

/** What the version of a rule's dry runs is read from: its firings, my last look, its saves. */
const versionOf = (view: RuleView, settled: number): string =>
  `${view.updatedAt}:${view.shadow?.seenAt ?? 0}:${view.standing}:${settled}`

/**
 * Where "Last 7 days" of a rule is: the editor of the app for one of mine, its plugin's page for
 * one it saved with one; `null` when there is none.
 */
const editorOf = (view: RuleView): string | null =>
  view.owner === CORE_RULES_OWNER
    ? `/automations/${encodeURIComponent(view.id)}`
    : (view.editor ?? null)

/**
 * The dry runs of a rule that starts as one, at the top of its page (the app's, or a plugin's):
 * its mark and Go live (`l`); when five wait for me, that what happens meanwhile is skipped, and
 * Seen; what they add up to; then each one, the newest first, which opens on what it held (opening
 * one is looking at it). Nothing for a rule that is live and made none.
 */
export const DryRunsTab = ({ owner, rule, eventLabel }: DryRunsTabProps) => {
  const t = useT(SdkWebMessages)
  const view = useAtomValue(ruleViewAtom(ruleKeyOf({ owner, id: rule })))
  const automations = useAtomValue(automationsAtom)
  const key = ruleKeyOf({ owner, id: rule })
  const settled = AsyncResult.isSuccess(automations)
    ? automations.value.firings
        .filter((one) => `${one.owner}/${one.rule}` === key)
        .reduce((latest, one) => Math.max(latest, one.settledAt), 0)
    : 0
  const atom = dryRunsAtom(dryRunsKeyOf(owner, rule, view == null ? "" : versionOf(view, settled)))
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const seen = useAtomSet(seenDryRunsAtom, { mode: "promiseExit" })
  const [goLive, setGoLive] = useState(false)
  /** The newest dry run I marked seen here: until a newer one comes, the page says I looked. */
  const [looked, setLooked] = useState<number | null>(null)
  const goLiveRef = useRef<HTMLButtonElement & HTMLAnchorElement>(null)
  const shadow = view?.standing === "shadow"

  const underWay =
    AsyncResult.isSuccess(result) && result.value.runs.some((one) => isRunUnderWay(one.run.status))
  useEffect(() => {
    if (!underWay) return
    const timer = setInterval(refresh, UNDER_WAY_EVERY_MS)
    return () => clearInterval(timer)
  }, [underWay, refresh])

  useShortcut(
    {
      id: "automations.goLive",
      keys: ["l"],
      scope: "target",
      group: SdkWebMessages.text("goLive.shortcutGroup"),
      label: SdkWebMessages.text("goLive.shortcut"),
      run: () => {
        if (shadow) setGoLive(true)
      },
    },
    [shadow],
  )

  if (view === undefined) {
    return (
      <span role="status" aria-label={t("dryRuns.loading")}>
        <SkeletonText lines={3} />
      </span>
    )
  }
  if (view === null) return null
  const total = AsyncResult.isSuccess(result) ? result.value.total : 0
  if (!shadow && total === 0) return null

  const event = eventLabel ?? view.on[0]
  const editor = editorOf(view)
  const lookUpTo = async (upTo: number) => {
    const exit = await seen({ payload: { owner, rule, upTo } })
    if (Exit.isFailure(exit)) toast({ tone: "danger", title: t("dryRuns.seenFailed") })
    return Exit.isSuccess(exit)
  }
  const newest = AsyncResult.isSuccess(result)
    ? result.value.runs.reduce((at, one) => Math.max(at, one.run.createdAt), 0)
    : 0
  const justLooked = looked !== null && looked >= newest
  const seeAll = async () => {
    if (await lookUpTo(newest)) setLooked(newest)
  }
  const onOpened = (dryRun: DryRun) => {
    const seenAt = view.shadow?.seenAt ?? Number.POSITIVE_INFINITY
    if (dryRun.run.createdAt > seenAt) void lookUpTo(dryRun.run.createdAt)
  }

  return (
    <Section
      title={t("dryRuns.title")}
      actions={
        shadow ? (
          <Button
            ref={goLiveRef}
            size="sm"
            variant="primary"
            icon={Rocket}
            shortcut="L"
            showShortcut
            onClick={() => setGoLive(true)}
          >
            {t("goLive.open")}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {shadow ? (
          <p className="flex flex-wrap items-center gap-2 text-secondary">
            <Badge icon={FlaskConical} tone="info">
              {t("dryRuns.mark")}
            </Badge>
            {t("dryRuns.markHelp")}
          </p>
        ) : null}
        {AsyncResult.isFailure(result) ? (
          <Banner
            tone="danger"
            icon={CircleAlert}
            actions={
              <Button size="sm" variant="secondary" onClick={refresh}>
                {t("dryRuns.retry")}
              </Button>
            }
          >
            {t("dryRuns.error")}
          </Banner>
        ) : !AsyncResult.isSuccess(result) ? (
          <span role="status" aria-label={t("dryRuns.loading")}>
            <SkeletonText lines={3} />
          </span>
        ) : (
          <>
            {shadow && !justLooked && result.value.unseen >= DRY_RUNS_BEFORE_REVIEW ? (
              <Banner
                tone="waiting"
                icon={Eye}
                actions={
                  <Button size="sm" variant="secondary" onClick={() => void seeAll()}>
                    {t("dryRuns.seen")}
                  </Button>
                }
              >
                {t("dryRuns.toLook", { count: result.value.unseen })}
              </Banner>
            ) : justLooked && shadow ? (
              <p role="status" className="text-secondary">
                {event === undefined ? t("dryRuns.seenDoneTime") : t("dryRuns.seenDone", { event })}
              </p>
            ) : null}
            {result.value.total === 0 ? (
              <p className="flex flex-wrap items-center gap-x-2 text-secondary">
                {event === undefined ? t("dryRuns.emptyTime") : t("dryRuns.empty", { event })}
                {editor === null ? null : (
                  <Button variant="link" iconEnd={ChevronRight} href={hrefOf(editor)}>
                    {t("dryRuns.lastWeek")}
                  </Button>
                )}
              </p>
            ) : (
              <>
                <p className="text-primary tabular-nums">
                  {t("dryRuns.summary", {
                    total: result.value.total,
                    held: result.value.held,
                    failed: result.value.failed,
                    cost: result.value.costUsd,
                    since: view.shadow?.since ?? 0,
                  })}
                </p>
                <Card padding="none">
                  <ul
                    aria-label={t("dryRuns.title")}
                    className="flex flex-col divide-y divide-subtle"
                  >
                    {result.value.runs.map((one) => (
                      <DryRunRow key={one.run.id} dryRun={one} onOpened={onOpened} />
                    ))}
                  </ul>
                </Card>
                {result.value.total > result.value.runs.length ? (
                  <p className="text-small text-secondary">
                    {t("dryRuns.shownMore", {
                      count: result.value.total - result.value.runs.length,
                    })}
                  </p>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
      <GoLiveDialog
        owner={owner}
        rule={rule}
        open={goLive}
        onOpenChange={setGoLive}
        returnFocus={() => goLiveRef.current?.focus()}
      />
    </Section>
  )
}
