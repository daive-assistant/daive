import {
  DEFAULT_LATE,
  FAILURES_BEFORE_FALL_BACK,
  issueText,
  type RunSummary,
  type Text,
  upcoming,
  whenText,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Chip,
  ConfirmDialog,
  DataList,
  Dialog,
  Disclosure,
  IconButton,
  Menu,
  type MenuEntry,
  Section,
} from "@daive/sdk/ui"
import {
  AloneSwitch,
  causeTextOf,
  DryRunsTab,
  dryRunRuleAtom,
  hrefOf,
  loadableOf,
  RunStatusBadge,
  useHost,
  useLateWords,
  useLaunch,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CirclePause,
  CirclePower,
  ExternalLink,
  FlaskConical,
  MoreHorizontal,
  Play,
  Power,
  SquarePen,
  Trash2,
} from "lucide-react"
import { useEffect, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import {
  deleteScheduleAtom,
  PLUGIN_ID,
  scheduleRunsAtom,
  setScheduleHereAtom,
} from "../data/atoms.ts"
import type { ScheduleState } from "../model/state.ts"
import { volumeOf } from "../model/volume.ts"
import { LastWeek } from "./LastWeek.tsx"
import { usePauseMenu } from "./PauseMenu.tsx"
import { labelOf } from "./ScheduleList.tsx"
import { STATE_LOOK, StateBadge } from "./StateBadge.tsx"
import type { ScheduleWorld } from "./world.ts"

/** How many next times the pane says. */
const NEXT_TIMES = 3

/** The states the pane explains under its head, with what lifts them. */
const NOTICED: ReadonlySet<ScheduleState> = new Set([
  "unreadable",
  "gone",
  "actionGone",
  "needsFolder",
  "offHere",
  "paused",
  "needsApproval",
  "fellBack",
  "asksFirst",
])

/** A run of the schedule's rule: its day and time, its status, how long, a link to it. */
const RunLine = ({ run }: { readonly run: RunSummary }) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  const at = run.startedAt ?? run.createdAt
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-2.5 text-small">
      <span className="w-28 shrink-0 text-secondary">
        {f.date(at)}, {f.time(at)}
      </span>
      {run.shadow === true ? (
        <Chip icon={FlaskConical} tone="info">
          {t("pane.dryRun")}
        </Chip>
      ) : null}
      <RunStatusBadge status={run.status} forMe={run.waitingForMe} paused={run.paused} />
      {run.startedAt !== null && run.endedAt !== null ? (
        <span className="text-secondary">{f.duration(run.endedAt - run.startedAt)}</span>
      ) : null}
      {run.error === null ? null : (
        <span className="min-w-0 flex-1 truncate text-danger">
          <TextView text={run.error} />
        </span>
      )}
      <a className="ml-auto text-accent hover:underline" href={hrefOf(`/runs/${run.id}`)}>
        {t("pane.openRun")}
      </a>
    </li>
  )
}

/**
 * One schedule, in place of the list (screen 3): its head (where it stands, Run now, its menu),
 * its file, its moment and next times, what it runs and where, how it starts (the core's own
 * components: `DryRunsTab` and Go live while it is a dry run, `AloneSwitch` after), its last runs.
 * Run now opens the launch dialog prefilled: the launch is mine, not its rule's.
 */
export const SchedulePane = ({
  entry,
  world,
  onEdit,
  onClose,
  onTurnOn,
  pauseAtOnce = false,
  onPauseShown,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  readonly onEdit: () => void
  readonly onClose: () => void
  readonly onTurnOn: (entry: ScheduleEntry) => void
  /** Open its pause's choices at once (`?pause=1`, the palette's « Pause {label} »). */
  readonly pauseAtOnce?: boolean
  /** Its pause's choices were opened as asked. */
  readonly onPauseShown?: () => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const host = useHost()
  const launch = useLaunch()
  const lateWords = useLateWords()
  const setHere = useAtomSet(setScheduleHereAtom, { mode: "promiseExit" })
  const remove = useAtomSet(deleteScheduleAtom, { mode: "promiseExit" })
  const dryRunAgain = useAtomSet(dryRunRuleAtom, { mode: "promiseExit" })
  const runs = useAtomValue(scheduleRunsAtom(entry.name))
  const [deleting, setDeleting] = useState(false)
  const [forgetting, setForgetting] = useState(false)

  const document = entry.document
  const context = world.contextOf(entry)
  const state = world.stateOf(entry)
  const rule = context.rule ?? null
  const launchable = context.launchable ?? null
  const label = labelOf(entry)
  const here = entry.here

  /** `effect` done; a failure is told in a toast. */
  const tell = async (effect: Promise<Exit.Exit<unknown, unknown>>) => {
    const exit = await effect
    if (Exit.isFailure(exit)) {
      host.toast({
        tone: "danger",
        title: ScheduleMessages.text("change.failed"),
        body: causeTextOf(exit.cause),
      })
    }
    return Exit.isSuccess(exit)
  }
  const setFrom = (on: boolean, from: "now" | number | null) =>
    tell(setHere({ payload: { name: entry.name, on, from } }))

  const pause = usePauseMenu({
    label,
    now: world.now,
    onPause: (from) => void setFrom(true, from),
  })

  const launchInput = world.launchInputOf(entry)
  const canRun = launchInput !== null
  const runNow = () => {
    if (launchInput !== null) launch(launchInput)
  }
  const canPause = here?.on === true && document !== null

  useEffect(() => {
    if (!pauseAtOnce) return
    if (canPause) pause.choose()
    onPauseShown?.()
  }, [pauseAtOnce, canPause])

  useShortcut(
    {
      id: "schedules.runNow",
      keys: ["r"],
      scope: "target",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.runNow"),
      run: runNow,
    },
    [canRun, entry],
  )
  useShortcut(
    {
      id: "schedules.edit",
      keys: ["e"],
      scope: "target",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.edit"),
      run: () => {
        if (document !== null) onEdit()
      },
    },
    [document !== null, onEdit],
  )
  useShortcut(
    {
      id: "schedules.pause",
      keys: ["p"],
      scope: "target",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.pause"),
      run: () => {
        if (canPause) pause.choose()
      },
    },
    [canPause],
  )
  useShortcut(
    {
      id: "schedules.close",
      keys: ["escape"],
      scope: "target",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.close"),
      run: onClose,
    },
    [onClose],
  )

  const onHere = here?.on === true
  const menu: ReadonlyArray<MenuEntry> = [
    ...(onHere && document !== null
      ? [{ key: "pause", label: t("menu.pause"), icon: CirclePause, items: pause.items }]
      : []),
    ...(onHere
      ? [
          {
            key: "off",
            label: t("menu.turnOff"),
            icon: Power,
            onSelect: () => void setFrom(false, "now"),
          },
        ]
      : document !== null
        ? [
            {
              key: "on",
              label: t("list.turnOn"),
              icon: CirclePower,
              onSelect: () => onTurnOn(entry),
            },
          ]
        : []),
    ...(rule !== null && rule.standing !== "shadow" && world.kindOf(document?.action ?? "")?.dryRuns
      ? [
          {
            key: "dryRun",
            label: t("menu.dryRunAgain"),
            icon: FlaskConical,
            onSelect: () =>
              void tell(dryRunAgain({ payload: { owner: PLUGIN_ID, rule: entry.name } })),
          },
        ]
      : []),
    { type: "separator", key: "end" },
    entry.state === "gone"
      ? {
          key: "forget",
          label: t("menu.forget"),
          icon: Trash2,
          tone: "danger",
          onSelect: () => setForgetting(true),
        }
      : {
          key: "delete",
          label: t("menu.delete"),
          icon: Trash2,
          tone: "danger",
          onSelect: () => setDeleting(true),
        },
  ]

  const next =
    document === null || document.when._tag === "Once"
      ? []
      : upcoming(
          document.when,
          Math.max(world.now, here?.from ?? world.now),
          NEXT_TIMES,
          world.zone,
        )
  const nextWords = next.map((at, index) =>
    index === 0
      ? `${f.date(at)}, ${f.time(at)}, ${f.distance(at, world.now)}`
      : `${f.date(at)}, ${f.time(at)}`,
  )
  const ranRuns = AsyncResult.isSuccess(runs) ? runs.value : []
  const volume = document === null ? null : volumeOf(ranRuns, document.when, world.zone)
  const kind = world.kindOf(document?.action ?? "")

  return (
    <article aria-labelledby={`schedule-${entry.name}`} className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h2
            id={`schedule-${entry.name}`}
            className="min-w-0 truncate text-title font-semibold text-primary"
          >
            {label}
          </h2>
          <StateBadge state={state} />
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="secondary"
              icon={Play}
              shortcut="r"
              disabled={!canRun}
              onClick={runNow}
            >
              {t("pane.runNow")}
            </Button>
            <Menu
              aria-label={t("pane.more")}
              align="end"
              items={menu}
              trigger={<IconButton icon={MoreHorizontal} label={t("pane.more")} />}
            />
          </div>
        </div>
        <p className="text-small text-secondary">
          <span className="font-mono">{`schedules/${entry.name}.json`}</span>
          {entry.inGit === true ? ` · ${t("pane.inGit")}` : null}
        </p>
        {document === null ? null : (
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 text-body">
            <span className="font-medium text-primary">
              <TextView text={whenText(document.when)} />
            </span>
            <Button size="sm" variant="ghost" icon={SquarePen} shortcut="e" onClick={onEdit}>
              {t("pane.edit")}
            </Button>
          </div>
        )}
        {document === null ? null : (
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-small text-secondary">
            <span>
              {nextWords.length === 0
                ? t("pane.noNext")
                : t("pane.next", { times: nextWords.join(" · ") })}
            </span>
            <span>{t("pane.ifMissed", { words: lateWords(document.late ?? DEFAULT_LATE) })}</span>
          </p>
        )}
        {document === null ? null : (
          // Spec 21: a schedule shows its replayed week where an automation shows its event preview.
          <Disclosure title={t("pane.lastWeek")} persistKey="schedules.lastWeek">
            <LastWeek
              when={document.when}
              late={document.late ?? DEFAULT_LATE}
              now={world.now}
              zone={world.zone}
              title={false}
            />
          </Disclosure>
        )}
      </header>

      {NOTICED.has(state) ? (
        <StateNotice
          lastFailure={ranRuns.find((run) => run.id === rule?.fellBack?.run)?.error ?? null}
          entry={entry}
          state={state}
          world={world}
          onEdit={onEdit}
          onTurnOn={() => onTurnOn(entry)}
          onResume={() => void setFrom(true, "now")}
          onForget={() => setForgetting(true)}
        />
      ) : null}

      {document === null ? null : (
        <DataList
          items={[
            {
              key: t("pane.runs"),
              value: (
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span>{launchable === null ? document.action : text(launchable.label)}</span>
                  {kind === null ? null : <Chip>{text(kind.label)}</Chip>}
                  {launchable?.editor === undefined ? null : (
                    <a
                      className="inline-flex items-center gap-1 text-accent hover:underline"
                      href={hrefOf(launchable.editor)}
                    >
                      <ExternalLink aria-hidden className="size-3.5" />
                      {t("pane.openAction")}
                    </a>
                  )}
                  {Object.entries(document.inputs).map(([name, value]) => (
                    <span key={name} className="w-full text-small text-secondary">
                      {name}: {typeof value === "string" ? value : JSON.stringify(value)}
                    </span>
                  ))}
                </span>
              ),
            },
            { key: t("pane.in"), value: context.workspace?.name ?? t("pane.noWorkspace") },
            ...(volume === null
              ? []
              : [
                  {
                    key: t("pane.volume"),
                    value: `${text(volume.often)} · ${
                      volume.usualMs === null
                        ? t("volume.unknown")
                        : t("volume.usually", { duration: f.duration(volume.usualMs) })
                    }`,
                  },
                ]),
          ]}
        />
      )}

      <Section title={t("pane.howItStarts")}>
        {rule === null ? (
          <p className="text-small text-secondary">{t("pane.noRule")}</p>
        ) : rule.standing === "shadow" ? (
          <DryRunsTab owner={PLUGIN_ID} rule={entry.name} />
        ) : (
          <AloneSwitch owner={PLUGIN_ID} rule={entry.name} />
        )}
      </Section>

      <Section title={t("pane.lastRuns")}>
        <RunsOf runs={runs} />
      </Section>

      {pause.dialog}
      <DeleteDialog
        open={deleting}
        onOpenChange={setDeleting}
        entry={entry}
        label={label}
        onTurnOff={async () => {
          setDeleting(false)
          await setFrom(false, "now")
        }}
        onDelete={async () => {
          setDeleting(false)
          if (
            await tell(remove({ payload: { name: entry.name, base: entry.digest, forget: false } }))
          )
            onClose()
        }}
      />
      <ConfirmDialog
        open={forgetting}
        onOpenChange={setForgetting}
        title={t("forget.title", { name: entry.name })}
        body={t("forget.body")}
        confirmLabel={t("forget.confirm")}
        tone="danger"
        onConfirm={async () => {
          if (await tell(remove({ payload: { name: entry.name, base: "", forget: true } })))
            onClose()
        }}
      />
    </article>
  )
}

/** The last runs of the schedule's rule, as they are read. */
const RunsOf = ({
  runs,
}: {
  readonly runs: AsyncResult.AsyncResult<ReadonlyArray<RunSummary>, unknown>
}) => {
  const t = useT(ScheduleMessages)
  const state = loadableOf(runs)
  if (state._tag === "Loading") return null
  if (state._tag === "Failed")
    return <p className="text-small text-danger">{t("pane.runsError")}</p>
  if (state.value.length === 0)
    return <p className="text-small text-secondary">{t("pane.noRuns")}</p>
  return (
    <ul className="flex min-w-0 flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
      {state.value.map((run) => (
        <RunLine key={run.id} run={run} />
      ))}
    </ul>
  )
}

/**
 * Delete: a file in git goes for everyone at their next pull, so turning it off here is offered
 * first, and is the default; a file out of git is deleted once I confirm.
 */
const DeleteDialog = ({
  open,
  onOpenChange,
  entry,
  label,
  onTurnOff,
  onDelete,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly entry: ScheduleEntry
  readonly label: string
  readonly onTurnOff: () => Promise<void>
  readonly onDelete: () => Promise<void>
}) => {
  const t = useT(ScheduleMessages)
  if (entry.inGit !== true) {
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("delete.title", { label })}
        body={t("delete.plain", { name: entry.name })}
        confirmLabel={t("delete.file")}
        tone="danger"
        onConfirm={onDelete}
      />
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t("delete.title", { label })}
      footer={
        <>
          <Button variant="danger" onClick={() => void onDelete()}>
            {t("delete.file")}
          </Button>
          <Button variant="primary" autoFocus onClick={() => void onTurnOff()}>
            {t("delete.turnOff")}
          </Button>
        </>
      }
    >
      <p className="text-body text-primary">{t("delete.inGit", { name: entry.name })}</p>
    </Dialog>
  )
}

/** Why the schedule does not run as it says, or waits, and what lifts it. */
const StateNotice = ({
  lastFailure,
  entry,
  state,
  world,
  onEdit,
  onTurnOn,
  onResume,
  onForget,
}: {
  /** The error of the last of its failures in a row, once its runs are read. */
  readonly lastFailure: Text | null
  readonly entry: ScheduleEntry
  readonly state: ScheduleState
  readonly world: ScheduleWorld
  readonly onEdit: () => void
  readonly onTurnOn: () => void
  readonly onResume: () => void
  readonly onForget: () => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const context = world.contextOf(entry)
  const look = STATE_LOOK[state]
  const tone = look.tone === "working" ? "info" : look.tone
  const say = (one: Text) => <TextView text={one} />
  const body = (() => {
    switch (state) {
      case "unreadable":
        return (
          <div className="flex flex-col gap-1">
            {entry.issues.map((issue, index) => (
              <span key={index}>{say(issueText(issue))}</span>
            ))}
            <span>{t("say.unreadable")}</span>
          </div>
        )
      case "gone":
        return t("say.gone")
      case "actionGone":
        return t("say.actionGone", { action: entry.document?.action ?? "" })
      case "needsFolder":
        return t("say.needsFolder", {
          repo: entry.document?.workspace?.repo ?? entry.document?.workspace?.name ?? "",
        })
      case "offHere":
        return t("say.offHere")
      case "paused": {
        const from = entry.here?.from ?? null
        return from === null
          ? t("say.pausedForever")
          : t("say.pausedUntil", { until: f.date(from) })
      }
      case "needsApproval":
        return context.launchable?.waitsAlone === undefined
          ? null
          : say(context.launchable.waitsAlone)
      case "fellBack":
        return lastFailure === null
          ? t("say.fellBack", { n: FAILURES_BEFORE_FALL_BACK })
          : t("say.fellBackLast", { n: FAILURES_BEFORE_FALL_BACK, reason: text(lastFailure) })
      default:
        return t("say.asksFirst")
    }
  })()
  const actions = (() => {
    switch (state) {
      case "gone":
        return (
          <Button size="sm" variant="secondary" onClick={onForget}>
            {t("pane.forget")}
          </Button>
        )
      case "actionGone":
        return (
          <Button size="sm" variant="secondary" onClick={onEdit}>
            {t("pane.pickAnother")}
          </Button>
        )
      case "needsFolder":
        return (
          <Button size="sm" variant="secondary" onClick={onTurnOn}>
            {t("pane.pickWorkspace")}
          </Button>
        )
      case "offHere":
        return (
          <Button size="sm" variant="secondary" onClick={onTurnOn}>
            {t("list.turnOn")}
          </Button>
        )
      case "paused":
        return (
          <Button size="sm" variant="secondary" onClick={onResume}>
            {t("pane.resume")}
          </Button>
        )
      case "needsApproval": {
        const editor = context.launchable?.editor
        return editor === undefined ? null : (
          <Button size="sm" variant="secondary" href={hrefOf(editor)}>
            {t("pane.reviewApprove")}
          </Button>
        )
      }
      case "fellBack": {
        const run = context.rule?.fellBack?.run
        return run === undefined ? null : (
          <Button size="sm" variant="secondary" href={hrefOf(`/runs/${run}`)}>
            {t("pane.openRun")}
          </Button>
        )
      }
      default:
        return null
    }
  })()
  return (
    <Banner tone={tone} icon={look.icon} actions={actions}>
      {body}
    </Banner>
  )
}
