import {
  ChecksMessages,
  isDaivePage,
  isRunUnderWay,
  launchableIn,
  liveTasksOf,
  outputFormKey,
  pageField,
  type Run,
  RunMessages,
  subjectKey,
  type Text,
  WorkMessages,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ConfirmDialog,
  CopyButton,
  Dot,
  Duration,
  ErrorState,
  IconButton,
  KeyValueGrid,
  LogView,
  Menu,
  Page,
  PageHeader,
  PageNotFound,
  RelativeTime,
  Section,
  SkeletonHeader,
  SkeletonText,
  Tabs,
  toast,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  catalogValueAtom,
  causeTextOf,
  failureTextOf,
  hrefOf,
  navigate,
  type PageProps,
  PluginBoundary,
  RunStatusBadge,
  routeOf,
  runAtom,
  useActionLooks,
  useLaunch,
  usePageContext,
  usePath,
  VerdictBadge,
  workAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, type Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowUpRight,
  CircleAlert,
  CirclePause,
  CircleSlash,
  Copy,
  Ellipsis,
  FileDiff,
  History,
  Hourglass,
  ListChecks,
  ListTree,
  OctagonX,
  Pause,
  Pencil,
  Play,
  Quote,
  RotateCcw,
  ShieldCheck,
  ShieldQuestionMark,
  Square,
  SquareArrowOutUpRight,
  X,
} from "lucide-react"
import { Fragment, type ReactNode, useState } from "react"
import { checkoutText, SubjectTile, TargetChip } from "../../catalog/index.ts"
import { RunReview } from "../../reviews/index.ts"
import { SessionConversation, SessionStatus, sessionsAtom } from "../../sessions/index.ts"
import { AnswersLine } from "../components/AnswersLine.tsx"
import { CheckCard } from "../components/CheckCard.tsx"
import { DryRunBanner, WouldDoList } from "../components/DryRun.tsx"
import { HoldBanner } from "../components/HoldBanner.tsx"
import { OutputCard } from "../components/OutputCard.tsx"
import { DryRunBadge, LimitBadge, ReadOutsideBadge } from "../components/RunBadges.tsx"
import { PluginRunActions, RunWorkTree } from "../components/RunTile.tsx"
import { SeenCard } from "../components/SeenCard.tsx"
import { useKindWord } from "../components/useKindWord.ts"
import { useNow } from "../components/useNow.ts"
import { WaitList } from "../components/WaitView.tsx"
import {
  abandonRunAtom,
  dismissRunAtom,
  pauseRunAtom,
  resumeRunAtom,
  runLogAtom,
  runProgressAtom,
  stopRunAtom,
} from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { isDryRun } from "../model/answers.ts"
import {
  bodyOrderOf,
  type RunBodySlot,
  type RunPageChoice,
  shownSessionsOf,
} from "../model/runPageModel.ts"
import {
  againOf,
  asksMe,
  declaredInputOf,
  durationOf,
  isUnknownRun,
  movesOf,
  printedOf,
  queryOf,
  valueText,
} from "../model/runsModel.ts"

const SOURCE_KEYS = {
  typed: "source.typed",
  target: "source.target",
  workspace: "source.workspace",
  value: "source.value",
  default: "source.default",
  none: "source.none",
} as const

/** Says what happened, or why it did not, in a toast. */
const tell = (exit: Exit.Exit<unknown, unknown>, done: string) => {
  const failed = failureTextOf(exit)
  toast(
    failed === null
      ? { tone: "success", title: done }
      : { tone: "danger", title: <TextView text={failed} /> },
  )
}

/** A refusal of a confirmed move, as the dialog shows it. */
const describeRefusal = (cause: unknown) => <TextView text={causeTextOf(Cause.fail(cause))} />

/**
 * What it prints, a terminal following its end. A line that names one of the run's sessions is
 * left out: the session's card says it. Nothing for a run whose sessions say everything.
 */
const RunLog = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const log = useAtomValue(runLogAtom(run.id))
  const running = isRunUnderWay(run.status)
  const title = running ? t("printing") : t("printed")
  if (AsyncResult.isInitial(log)) {
    return (
      <Section title={title}>
        <SkeletonText lines={3} />
      </Section>
    )
  }
  // A failure after a success keeps what was already read, with the failure above it.
  const read = AsyncResult.isSuccess(log)
    ? Option.some(log.value)
    : Option.map(log.previousSuccess, (one) => one.value)
  const failed = AsyncResult.isFailure(log)
  if (failed && Option.isNone(read)) {
    return (
      <Section title={title}>
        <ErrorState
          title={t("logLoadFailed")}
          message={<TextView text={causeTextOf(log.cause)} />}
        />
      </Section>
    )
  }
  const raw = Option.getOrElse(read, () => "")
  const text = printedOf(raw, run.sessions)
  if (!failed) {
    if (text.trim() === "" && raw !== "") return null
    if (text === "" && run.sessions.length > 0) return null
  }
  return (
    <Section title={title}>
      {failed ? (
        <ErrorState
          title={t("logLoadFailed")}
          message={<TextView text={causeTextOf(log.cause)} />}
        />
      ) : null}
      <LogView
        text={text}
        aria-label={title}
        empty={running ? t("nothingYet") : t("nothingWritten")}
      />
    </Section>
  )
}

/** What I can do on the run, in its header: pause, stop, abandon, run again, resume, and more. */
const Moves = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const catalog = useAtomValue(catalogValueAtom)
  const kind = catalog?.actionKinds.find((one) => one.kind === run.subject.kind)
  const editor = catalog === null ? undefined : launchableIn(catalog, run.subject)?.editor
  const moves = movesOf(run, kind ?? {})
  const launch = useLaunch()
  const [confirmStop, setConfirmStop] = useState(false)
  const [confirmAbandon, setConfirmAbandon] = useState(false)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const pause = useAtomSet(pauseRunAtom, { mode: "promiseExit" })
  const abandon = useAtomSet(abandonRunAtom, { mode: "promiseExit" })
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const dismiss = useAtomSet(dismissRunAtom, { mode: "promiseExit" })
  const payload = { payload: { id: run.id } }
  // What closes with the processes of its sessions, said on the button: no surprise.
  const tree = useAtomValue(workAtom({ _tag: "Run", id: run.id }))
  const background = AsyncResult.isSuccess(tree) ? liveTasksOf(tree.value.values()) : 0
  const tw = useT(WorkMessages)
  return (
    <>
      {moves.dismiss ? (
        <Button
          variant="ghost"
          icon={X}
          onClick={async () => tell(await dismiss(payload), t("dismissed"))}
        >
          {t("dismiss")}
        </Button>
      ) : null}
      {moves.pause ? (
        <Button
          variant="secondary"
          icon={Pause}
          onClick={async () => tell(await pause(payload), t("pausedToast"))}
        >
          {background > 0 ? tw("pauseWith", { count: background }) : t("pause")}
        </Button>
      ) : null}
      {moves.stop ? (
        <Button variant="secondary" icon={Square} onClick={() => setConfirmStop(true)}>
          {background > 0 ? tw("stopWith", { count: background }) : t("stop")}
        </Button>
      ) : null}
      {moves.abandon ? (
        <Button variant="secondary" icon={CircleSlash} onClick={() => setConfirmAbandon(true)}>
          {t("abandon")}
        </Button>
      ) : null}
      {moves.again ? (
        // A dry run's: the launch dialog, prefilled, launches it for real once its plan is made again.
        <Button variant="secondary" icon={RotateCcw} onClick={() => launch(againOf(run))}>
          {isDryRun(run.grant) ? t("runForReal") : t("again")}
        </Button>
      ) : null}
      {moves.resume ? (
        <Button
          variant="primary"
          icon={Play}
          onClick={async () => tell(await resume(payload), t("resumed"))}
        >
          {t("resume")}
        </Button>
      ) : null}
      <Menu
        align="end"
        aria-label={t("more")}
        trigger={<IconButton icon={Ellipsis} label={t("more")} variant="secondary" />}
        items={[
          {
            key: "copy",
            icon: Copy,
            label: t("copyId"),
            onSelect: () => void navigator.clipboard?.writeText(run.id),
          },
          {
            key: "runs",
            icon: History,
            label: t("seeActionRuns"),
            onSelect: () =>
              navigate(`/runs${queryOf({ tab: "all", kind: null, action: run.subject })}`),
          },
          ...(editor === undefined
            ? []
            : [
                {
                  key: "edit",
                  icon: Pencil,
                  label: t("editAction"),
                  onSelect: () => navigate(editor),
                },
              ]),
        ]}
      />
      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={t("stopTitle")}
        body={run.abandoning ? t("stopAbandonBody") : t("stopBody")}
        confirmLabel={t("stop")}
        tone="danger"
        onConfirm={async () => {
          const exit = await stop(payload)
          if (exit._tag === "Failure") throw Cause.squash(exit.cause)
          toast({ tone: "neutral", title: t("stopped") })
        }}
        describeError={describeRefusal}
      />
      <ConfirmDialog
        open={confirmAbandon}
        onOpenChange={setConfirmAbandon}
        title={t("abandonTitle")}
        body={kind?.cancels === true ? t("abandonBody") : t("abandonBodyPlain")}
        confirmLabel={t("abandon")}
        tone="danger"
        onConfirm={async () => {
          const exit = await abandon(payload)
          if (exit._tag === "Failure") throw Cause.squash(exit.cause)
          toast({ tone: "neutral", title: t("abandonAsked") })
        }}
        describeError={describeRefusal}
      />
    </>
  )
}

/**
 * "Check again": the checks of a run they failed run again on its folder as it is now, its body
 * never (`ResumeRun`).
 */
const CheckAgain = ({ run }: { readonly run: Run }) => {
  const t = useT(ChecksMessages)
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={ShieldCheck}
      title={t("checkAgainHint")}
      onClick={async () => tell(await resume({ payload: { id: run.id } }), t("checkingAgain"))}
    >
      {t("checkAgain")}
    </Button>
  )
}

/** What stops it or what it waits for, each wait answered in place: interrupted, failed, waiting, queued. */
const StateBanner = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  switch (run.status) {
    case "interrupted":
      // My own pause: said plainly, not in the waiting tone.
      if (run.paused) {
        return (
          <Banner tone="neutral" icon={CirclePause}>
            <span className="font-medium">
              <TextView text={run.error ?? RunMessages.text("paused")} />
            </span>{" "}
            {t("pausedBody")}
          </Banner>
        )
      }
      return (
        <Banner tone="waiting" icon={CirclePause}>
          <span className="font-medium">
            {run.error === null ? t("interruptedTitle") : <TextView text={run.error} />}
          </span>{" "}
          {t("interruptedBody")}
        </Banner>
      )
    case "failed":
      return (
        <Banner
          tone="danger"
          icon={OctagonX}
          actions={movesOf(run).checkAgain ? <CheckAgain run={run} /> : undefined}
        >
          <span className="font-medium">{t("failedTitle")}</span>{" "}
          {run.error === null ? null : <TextView text={run.error} />}
        </Banner>
      )
    case "waiting": {
      // Waiting on nothing of mine (a kind's wait `forMe: false`): said in words, neutral.
      const forMe = asksMe(run)
      return (
        <Banner tone={forMe ? "waiting" : "neutral"} icon={forMe ? ShieldQuestionMark : Hourglass}>
          <span className="font-medium">{t(forMe ? "waitingTitle" : "waitingNotForMeTitle")}</span>
          <div className="mt-2">
            <WaitList run={run} />
          </div>
        </Banner>
      )
    }
    case "queued":
      return <HoldBanner run={run} />
    default:
      return null
  }
}

/** A heading of the aside, in small caps. */
const AsideBlock = ({
  title,
  children,
}: {
  readonly title: ReactNode
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-2">
    <h2 className="text-caption font-medium tracking-wider text-tertiary uppercase">{title}</h2>
    {children}
  </section>
)

/**
 * The inputs, in the aside: each by its label, its value as Markdown, where it came from, text
 * written by others marked so (an icon and its words).
 */
const RunInputs = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const catalog = useAtomValue(catalogValueAtom)
  if (run.inputs.length === 0) return null
  return (
    <AsideBlock title={t("inputs")}>
      <dl className="divide-y divide-subtle overflow-hidden rounded-lg border border-subtle">
        {run.inputs.map((input) => {
          const declared = declaredInputOf(catalog, run.subject, input.name)
          const label = declared?.label ?? null
          return (
            <div key={input.name} className="flex min-w-0 flex-col gap-1 px-3 py-2">
              <dt className="flex min-w-0 items-center gap-2 text-small">
                <span className="min-w-0 truncate font-medium text-primary">
                  {label === null ? input.name : show(label)}
                </span>
                {label === null ? null : (
                  <span className="shrink-0 font-mono text-caption text-tint-violet-fg">
                    {input.name}
                  </span>
                )}
                <span className="ml-auto flex shrink-0 items-center gap-1 text-caption text-tertiary">
                  {t(SOURCE_KEYS[input.source])}
                  {input.trust === "own" ? null : (
                    <span title={t("untrusted")} className="flex items-center text-waiting">
                      <Quote aria-hidden className="size-3" />
                      <span className="sr-only">{t("untrusted")}</span>
                    </span>
                  )}
                </span>
              </dt>
              <dd className="min-w-0 break-words text-primary">
                <Markdown
                  source={valueText(input.value, declared?.type)}
                  variant="compact"
                  fold={{ maxHeight: 120 }}
                />
              </dd>
            </div>
          )
        })}
      </dl>
    </AsideBlock>
  )
}

/** The aside: its inputs, what it ran on, what it made, its cost, its exit, its id. */
const Details = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const targets = Object.values(run.targets).flat()
  return (
    <div className="flex flex-col gap-6">
      <RunInputs run={run} />
      {targets.length === 0 ? null : (
        <AsideBlock title={t("targets")}>
          <div className="flex flex-wrap gap-1.5">
            {targets.map((ref) => (
              <TargetChip
                key={`${ref.kind}:${ref.id}`}
                target={{ kind: ref.kind, id: ref.id }}
                label={ref.label}
              />
            ))}
          </div>
        </AsideBlock>
      )}
      {run.produced.length === 0 ? null : (
        <AsideBlock title={t("produced")}>
          <div className="flex flex-wrap gap-1.5">
            {run.produced.map((ref) => (
              <TargetChip
                key={`${ref.kind}:${ref.id}`}
                target={{ kind: ref.kind, id: ref.id }}
                label={ref.label}
              />
            ))}
          </div>
        </AsideBlock>
      )}
      {run.usage === null ? null : (
        <AsideBlock title={t("cost")}>
          <span className="text-body text-primary tabular-nums">
            {f.usd(run.usage.costUsd)} · {t("turns", { n: run.usage.turns })}
          </span>
        </AsideBlock>
      )}
      {run.exit === null ? null : (
        <AsideBlock title={t("exit")}>
          <span className="font-mono text-mono-sm text-primary">
            {run.exit.code !== null
              ? t("exitCode", { code: run.exit.code })
              : t("exitSignal", { signal: run.exit.signal ?? "?" })}
          </span>
        </AsideBlock>
      )}
      <AsideBlock title={t("id")}>
        <span className="flex items-center gap-1 font-mono text-mono-sm text-secondary">
          <span className="truncate">{run.id}</span>
          <CopyButton value={run.id} size="sm" label={t("copyId")} />
        </span>
      </AsideBlock>
    </div>
  )
}

/** The section the run's action kind draws on its page (`actionLooks[kind].RunPanel`), if any. */
const KindPanel = ({ run }: { readonly run: Run }) => {
  const look = useActionLooks().get(run.subject.kind)
  const Panel = look?.value.RunPanel
  if (look === undefined || Panel === undefined) return null
  return (
    <PluginBoundary plugin={look.plugin} resetKey={run.id}>
      <Panel run={run} />
    </PluginBoundary>
  )
}

/**
 * The verdict, its summary and its link; declared by Claude in one of its sessions, never checked
 * by itself: when the action has checks, « Checked by Daive » stands beside it.
 */
const VerdictCard = ({
  result,
  byClaude,
  checked = false,
  editor,
}: {
  readonly result: NonNullable<Run["result"]>
  readonly byClaude: boolean
  /** Daive checks it beside: it says so, under its own title. */
  readonly checked?: boolean
  /** The action's editor, where a check is added; absent when its kind has none. */
  readonly editor?: string | undefined
}) => {
  const t = useT(RunsWebMessages)
  const tc = useT(ChecksMessages)
  return (
    <div
      data-testid="run-verdict"
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      {checked ? <h3 className="text-small font-medium text-tertiary">{tc("declared")}</h3> : null}
      <div className="flex min-w-0 items-start gap-2">
        <VerdictBadge verdict={result.verdict} byClaude={byClaude} />
        <p className="min-w-0 flex-1 text-body whitespace-pre-wrap text-primary">
          {result.summary}
        </p>
        {result.url === null ? null : (
          <a
            href={result.url}
            target="_blank"
            rel="noreferrer noopener"
            className="flex shrink-0 items-center gap-1 text-small font-medium text-link"
          >
            {t("open")}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        )}
      </div>
      {byClaude ? (
        <p className="flex flex-wrap items-center gap-x-2 text-caption text-tertiary">
          {checked ? tc("declaredHint") : <TextView text={RunMessages.text("verdictHint")} />}
          {checked || editor === undefined ? null : (
            <a
              href={hrefOf(editor)}
              data-testid="run-add-check"
              className="flex items-center gap-1 font-medium text-link hover:underline"
            >
              <ListChecks aria-hidden className="size-3.5" />
              {tc("addCheck")}
            </a>
          )}
        </p>
      ) : null}
    </div>
  )
}

/** The page of Daive the run leads to (`Run.page`), a click away. */
const PageCard = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  if (run.page === null || !isDaivePage(run.page)) return null
  return (
    <div
      data-testid="run-page"
      className="flex min-w-0 items-center gap-2 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      <p className="min-w-0 flex-1 text-body text-primary">{t("page")}</p>
      <Button
        variant="secondary"
        size="sm"
        icon={SquareArrowOutUpRight}
        href={hrefOf(run.page)}
        className="shrink-0"
      >
        {t("openPage")}
      </Button>
    </div>
  )
}

/**
 * The conversation of each session the run opened, as the session's page shows it: what Claude
 * did, its tools, its requests answered in place, without leaving; the session's page a click
 * away.
 */
const Conversations = ({
  run,
  choice,
}: {
  readonly run: Run
  /** What the run's kind says of its page (`ActionLook.runPage`). */
  readonly choice?: RunPageChoice | undefined
}) => {
  const t = useT(RunsWebMessages)
  const sessions = useAtomValue(sessionsAtom)
  const known = AsyncResult.isSuccess(sessions) ? sessions.value : []
  return shownSessionsOf(run.sessions, choice).map((id) => {
    const session = known.find((one) => one.id === id)
    return (
      <section
        key={id}
        aria-label={t("conversation")}
        data-testid="run-conversation"
        className="flex h-[calc(100vh-13rem)] min-h-[32rem] flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
      >
        <header className="flex min-w-0 items-center gap-2.5 border-b border-subtle px-4 py-2.5">
          {session === undefined ? null : <SessionStatus session={session} iconOnly />}
          <span className="text-body font-medium text-primary">{t("conversation")}</span>
          {session === undefined ? null : (
            <span className="min-w-0 truncate font-mono text-mono-sm text-tertiary">
              {session.title}
            </span>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={SquareArrowOutUpRight}
            href={hrefOf(`/sessions/${encodeURIComponent(id)}`)}
            className="ml-auto shrink-0"
          >
            {t("openSession")}
          </Button>
        </header>
        <SessionConversation session={id} />
      </section>
    )
  })
}

/**
 * "Steps": what the run started, as a tree (its steps, its sessions and their tasks), the levels
 * past the second folded, and its steps too when its kind has a panel of its own (`RunPanel`);
 * nothing when it started nothing.
 */
const RunSteps = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const progress = useAtomValue(runProgressAtom(run.id))
  // A kind that draws its run's steps on its panel: the tree keeps them folded.
  const panel = useActionLooks().get(run.subject.kind)?.value.RunPanel !== undefined
  if (progress === null) return null
  return (
    <Section title={t("steps")} count={progress.total}>
      <div
        data-testid="run-steps"
        className="rounded-xl border border-default bg-raised p-1 shadow-xs"
      >
        <RunWorkTree run={run.id} label={t("steps")} foldSteps={panel} />
      </div>
    </Section>
  )
}

/** "Abandoning", above what the abandon path waits for. */
const AbandoningBanner = () => {
  const t = useT(RunsWebMessages)
  return (
    <Banner tone="neutral" icon={CircleSlash}>
      <span className="font-medium">{t("abandoningTitle")}</span> {t("abandoningBody")}
    </Banner>
  )
}

const RunBody = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const catalog = useAtomValue(catalogValueAtom)
  // Where a check is added, for an action that has none yet.
  const launchable = catalog === null ? undefined : launchableIn(catalog, run.subject)
  const editor = launchable?.checks === undefined ? launchable?.editor : undefined
  // The page's subject, once the run is read: what ran, on what, and where it stands.
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      action: pageField.technical(subjectKey(run.subject)),
      status: pageField.technical(run.status),
      ...(run.outputForm === null
        ? {}
        : { output: pageField.technical(outputFormKey(run.outputForm.form)) }),
      targets: pageField.reference(
        Object.values(run.targets)
          .flat()
          .map((ref) => ref.label),
      ),
    },
  })
  const look = useActionLooks().get(run.subject.kind)
  const choice = look?.value.runPage
  const order = bodyOrderOf(choice, look?.value.RunPanel !== undefined)
  const slots: Record<RunBodySlot, ReactNode> = {
    results:
      run.checks !== null ? (
        // What Claude declared beside what Daive checked, which takes the place of what Daive
        // saw: side by side from 900 px.
        <div
          className={`grid items-start gap-3 ${run.result === null ? "" : "min-[900px]:grid-cols-2"}`}
        >
          {run.result === null ? null : (
            <VerdictCard result={run.result} byClaude={run.sessions.length > 0} checked />
          )}
          <CheckCard run={run} />
        </div>
      ) : run.result === null && run.receipt === null ? null : (
        // What Claude declared beside what Daive saw: side by side, one under the other when
        // the room is short.
        <div className="grid grid-cols-[repeat(auto-fit,minmax(18rem,1fr))] items-start gap-3">
          {run.result === null ? null : (
            <VerdictCard result={run.result} byClaude={run.sessions.length > 0} editor={editor} />
          )}
          <SeenCard run={run} />
        </div>
      ),
    output:
      run.outputForm === null || run.status !== "succeeded" ? null : (
        <OutputCard run={run} drawn={run.outputForm} />
      ),
    page: <PageCard run={run} />,
    conversations: <Conversations run={run} choice={choice} />,
    outputs:
      run.outputForm !== null || Object.keys(run.outputs).length === 0 ? null : (
        <Section title={t("outputs")}>
          <KeyValueGrid
            tone="output"
            aria-label={t("outputs")}
            items={Object.entries(run.outputs).map(([name, value]) => ({
              key: name,
              value: valueText(value, run.declared?.find((spec) => spec.name === name)?.type),
            }))}
          />
        </Section>
      ),
    panel: <KindPanel run={run} />,
    steps: <RunSteps run={run} />,
    log: <RunLog run={run} />,
  }
  return (
    <div className="flex flex-col gap-6">
      <AnswersLine run={run} />
      {run.abandoning ? <AbandoningBanner /> : null}
      <StateBanner run={run} />
      {isDryRun(run.grant) ? (
        <>
          <DryRunBanner run={run} />
          <WouldDoList run={run} />
        </>
      ) : null}
      {order.map((slot) => (
        <Fragment key={slot}>{slots[slot]}</Fragment>
      ))}
    </div>
  )
}

/** The line under the title: its kind, when, how long (live), where. Who answers for it is below. */
const RunLine = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const kind = useKindWord()(run.subject)
  const now = useNow(isRunUnderWay(run.status))
  const duration = durationOf(run, now)
  const times = [
    `${t("step.created")} ${f.dateTime(run.createdAt)}`,
    run.startedAt === null ? null : `${t("step.started")} ${f.dateTime(run.startedAt)}`,
    run.endedAt === null ? null : `${t("step.ended")} ${f.dateTime(run.endedAt)}`,
  ]
    .filter((line) => line !== null)
    .join("\n")
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-body text-secondary">
      <span>{kind}</span>
      <Dot />
      <span title={times}>
        <RelativeTime at={run.startedAt ?? run.createdAt} />
      </span>
      {duration === null ? null : (
        <>
          <Dot />
          <span className="tabular-nums">
            {t("tookFor")} <Duration ms={duration} />
          </span>
        </>
      )}
      <Dot />
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate">
          {run.placement.workspace} · <TextView text={checkoutText(run.placement.checkout)} />
        </span>
        <CopyButton value={run.placement.path} size="sm" />
      </span>
    </span>
  )
}

/** "Fix the CI · api!42", "+ 2" when it ran on more. */
const RunTitle = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const [first, ...more] = Object.values(run.targets).flat()
  return (
    <span>
      <TextView text={run.label} />
      {first === undefined ? null : (
        <span className="font-normal text-secondary">
          {" · "}
          {first.label}
          {more.length === 0 ? null : ` ${t("moreTargets", { n: more.length })}`}
        </span>
      )}
    </span>
  )
}

/** The words of a run's label, for the window's title. */
const useLabel = (label: Text): string => useText()(label)

/** The tab of a run's page the route shows: `/runs/:id/review` its review, else the run. */
type RunTab = "run" | "review"

const runTabOf = (route: string): RunTab => (route.endsWith("/review") ? "review" : "run")

/** The Run | Review tabs, links to their routes: one page for both (`frame`). */
const RunTabs = ({ run, tab }: { readonly run: Run; readonly tab: RunTab }) => {
  const t = useT(RunsWebMessages)
  const base = `/runs/${encodeURIComponent(run.id)}`
  return (
    <Tabs
      aria-label={t("runTabs")}
      value={tab}
      items={[
        { value: "run", label: t("pageTab.run"), icon: ListTree, href: hrefOf(base) },
        {
          value: "review",
          label: t("pageTab.review"),
          icon: FileDiff,
          href: hrefOf(`${base}/review`),
        },
      ]}
    />
  )
}

/** The Review tab: one review for what the run's sessions changed, with the sessions held. */
const RunReviewTab = ({ run }: { readonly run: Run }) => {
  const held = useAtomValue(sessionsAtom)
  return <RunReview run={run} held={held} />
}

/** The header and the body of a run once read. */
const RunView = ({
  run,
  stale,
  tab: routed,
}: {
  readonly run: Run
  /** Why the run could not be read again, when the page shows the last one read. */
  readonly stale: ReactNode
  readonly tab: RunTab
}) => {
  const t = useT(RunsWebMessages)
  // A run that opened no session has nothing to review: its page alone.
  const reviewable = run.sessions.length > 0
  const tab: RunTab = reviewable ? routed : "run"
  const kind = useKindWord()(run.subject)
  const label = useLabel(run.label)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          leading={<SubjectTile subject={run.subject} label={kind} />}
          title={<RunTitle run={run} />}
          documentTitle={`${label} · ${t("run")}`}
          breadcrumb={[{ label: t("title"), href: hrefOf("/runs") }]}
          status={
            <RunStatusBadge
              status={run.status}
              abandoning={run.abandoning}
              forMe={run.waitingForMe}
              paused={run.paused}
            />
          }
          chips={
            run.result === null &&
            run.limit === null &&
            !run.readOutside &&
            !isDryRun(run.grant) ? undefined : (
              <>
                {isDryRun(run.grant) ? <DryRunBadge /> : null}
                {run.result === null ? null : (
                  <VerdictBadge verdict={run.result.verdict} byClaude={run.sessions.length > 0} />
                )}
                {run.limit === null ? null : <LimitBadge limit={run.limit} />}
                {run.readOutside ? <ReadOutsideBadge /> : null}
              </>
            )
          }
          description={<RunLine run={run} />}
          toolbar={reviewable ? <RunTabs run={run} tab={tab} /> : undefined}
          actions={
            <>
              <PluginRunActions run={run} />
              <Moves run={run} />
            </>
          }
        />
      }
      aside={tab === "review" ? undefined : <Details run={run} />}
    >
      {stale === null ? null : (
        <Banner tone="danger" icon={CircleAlert}>
          {stale}
        </Banner>
      )}
      {tab === "review" ? <RunReviewTab run={run} /> : <RunBody run={run} />}
    </Page>
  )
}

/**
 * `/runs/:id`: a run, live: what it ran on and where, its waits answered in place, its steps, its
 * log. `/runs/:id/review`, the same page (`frame`) on its Review tab: one review for what its
 * sessions changed.
 */
const RunPage = ({ params }: PageProps) => {
  const id = params.id ?? ""
  const tab = runTabOf(routeOf(usePath()))
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("run"),
      run: pageField.technical(id),
      tab: pageField.technical(tab),
    },
  })
  const t = useT(RunsWebMessages)
  const result = useAtomValue(runAtom(id))
  const breadcrumb = [{ label: t("title"), href: hrefOf("/runs") }]

  if (AsyncResult.isInitial(result)) {
    return (
      <Page header={<SkeletonHeader />}>
        <SkeletonText lines={6} />
      </Page>
    )
  }
  if (AsyncResult.isFailure(result) && Option.isNone(result.previousSuccess)) {
    const error = Option.getOrUndefined(Cause.findErrorOption(result.cause))
    if (isUnknownRun(error)) {
      return (
        <PageNotFound
          title={t("notFoundTitle")}
          description={t("notFoundDescription")}
          breadcrumb={breadcrumb}
          back={{ label: t("backToRuns"), href: hrefOf("/runs") }}
        />
      )
    }
    return (
      <Page
        header={
          <PageHeader
            size="detail"
            title={t("run")}
            documentTitle={t("run")}
            breadcrumb={breadcrumb}
          />
        }
      >
        <ErrorState
          title={t("runLoadFailed")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      </Page>
    )
  }
  if (AsyncResult.isSuccess(result)) return <RunView run={result.value} stale={null} tab={tab} />
  const previous = Option.getOrThrow(result.previousSuccess).value
  return <RunView run={previous} stale={<TextView text={causeTextOf(result.cause)} />} tab={tab} />
}

export default RunPage
