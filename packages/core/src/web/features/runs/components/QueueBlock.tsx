import {
  type Expected,
  forecast,
  type HoldReason,
  type Preferences,
  type QueueView,
  RUNS_AT_ONCE,
  type RunSummary,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Dialog,
  ErrorState,
  IconButton,
  Input,
  List,
  Menu,
  type MenuEntry,
  type MovedTo,
  Popover,
  type RowSort,
  SkeletonRow,
  serverNow,
  toast,
} from "@daive/sdk/ui"
import {
  atOfLocalInput,
  causeTextOf,
  failureTextOf,
  localInputOf,
  navigate,
  runMarkOf,
  targetKindAtom,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option, Predicate } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChevronDown,
  CirclePause,
  Ellipsis,
  Folder,
  Hourglass,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { preferencesAtom, setPreferencesAtom } from "../../settings/index.ts"
import {
  approveRunsAtom,
  moveRunsAtom,
  queueAtom,
  removingAtom,
  seenOfAtom,
  setRunStartAtom,
  useQueueSections,
} from "../data/queue.ts"
import { runsAtom, stopRunAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  canStartNow,
  entryMoveOf,
  folderLabelOf,
  groupsOf,
  heldByMe,
  idsOfEntry,
  moveOf,
  previewOf,
  type ReasonContext,
  type Shift,
  shiftsOf,
  standstillOf,
  standstillText,
  targetLabelOf,
  type UpNextEntry,
  type WaitingLine,
  type WorkingLine,
} from "../model/queueModel.ts"
import { runRoute } from "../model/runsModel.ts"
import { CutByRestart } from "./CutByRestart.tsx"
import { ExpectedTime } from "./ExpectedTime.tsx"
import { PlanChanges } from "./PlanChanges.tsx"
import { AloneAgainButton, QueueRow, ReasonLine } from "./QueueRow.tsx"
import { useStartNow } from "./StartAnywayDialog.tsx"

/** How long a removed run can come back (`Undo`) before it is stopped. */
const UNDO_MS = 8_000
/** How long the times a move changed stay marked `↑` / `↓`. */
const MARKED_MS = 3_000

/** A section's title, its count, and what it says on its right. */
const SectionTitle = ({
  title,
  count,
  right,
}: {
  readonly title: string
  readonly count: string
  readonly right?: ReactNode
}) => (
  <div className="flex min-h-7 items-center gap-2 px-1">
    <h2 className="text-caption font-medium tracking-wider text-tertiary uppercase">{title}</h2>
    <span className="text-caption text-tertiary tabular-nums">{count}</span>
    {right === undefined ? null : <span className="ml-auto flex items-center gap-2">{right}</span>}
  </div>
)

/** The runs the list follows, by id, and what the reasons say of them. */
const useRunsById = (): {
  readonly byId: ReadonlyMap<string, RunSummary>
  readonly context: ReasonContext
} => {
  const runs = useAtomValue(runsAtom)
  const show = useText()
  return useMemo(() => {
    const byId = new Map(
      (AsyncResult.isSuccess(runs) ? runs.value : []).map((run) => [run.id, run]),
    )
    return {
      byId,
      context: {
        labelOf: (id) => {
          const run = byId.get(id)
          return run === undefined ? null : show(run.label)
        },
        targetOf: (id) => targetLabelOf(byId.get(id)),
        cut: (id) => byId.get(id)?.status === "interrupted",
      },
    }
  }, [runs, show])
}

/** Says how a move on the queue went, in a toast. */
const tell = (exit: Exit.Exit<unknown, unknown>, done: string) => {
  const failed = failureTextOf(exit)
  toast(
    failed === null
      ? { tone: "success", title: done }
      : { tone: "danger", title: <TextView text={failed} /> },
  )
}

/** Approve a run on the plan its page reads, or say the plan changed again. */
const useApprove = () => {
  const t = useT(RunsWebMessages)
  const approve = useAtomSet(approveRunsAtom, { mode: "promiseExit" })
  return async (runs: ReadonlyArray<{ readonly id: string; readonly seen: string }>) => {
    if (runs.length === 0) return
    const exit = await approve({ payload: { runs } })
    if (Exit.isSuccess(exit) && exit.value.changed.length > 0) {
      toast({ tone: "waiting", title: t("queue.changedAgain") })
      return
    }
    tell(exit, t("queue.approved", { n: runs.length }))
  }
}

/** The removals that wait for their `Undo` to pass, by run: they outlive the page. */
const removals = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Remove a queued run: its line hides, `Undo` brings it back for 8 s, then it is stopped. Nothing
 * of it is recreated.
 */
const useRemove = () => {
  const t = useT(RunsWebMessages)
  const setRemoving = useAtomSet(removingAtom)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  return (id: string) => {
    if (removals.has(id)) return
    const back = () =>
      setRemoving((before) => {
        const next = new Set(before)
        next.delete(id)
        return next
      })
    setRemoving((before) => new Set(before).add(id))
    const timer = setTimeout(async () => {
      removals.delete(id)
      const exit = await stop({ payload: { id } })
      // Stopped: its line leaves with the run. Not stopped: it comes back, and why is said.
      const failed = failureTextOf(exit)
      if (failed !== null) {
        back()
        toast({ tone: "danger", title: <TextView text={failed} /> })
      }
    }, UNDO_MS)
    removals.set(id, timer)
    toast({
      key: `queue-remove-${id}`,
      tone: "neutral",
      title: t("queue.removed"),
      durationMs: UNDO_MS,
      action: {
        label: t("queue.undo"),
        onClick: () => {
          clearTimeout(timer)
          removals.delete(id)
          back()
        },
      },
    })
  }
}

/** A root that works: its folder, how far its steps went, around when it ends. */
const WorkingRow = ({
  line,
  run,
}: {
  readonly line: WorkingLine
  readonly run: RunSummary | undefined
}) => {
  const t = useT(RunsWebMessages)
  const folder = run?.claims.folder ?? null
  return (
    <QueueRow
      id={line.id}
      run={run}
      mark={runMarkOf({ status: line.status })}
      meta={
        folder === null ? null : (
          <span className="flex items-center gap-1">
            <Folder aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="font-mono text-mono-sm">{folderLabelOf(folder)}</span>
          </span>
        )
      }
      why={line.steps === null ? undefined : t("queue.steps", line.steps)}
      time={<ExpectedTime at={line.endsAt} what="ends" />}
    />
  )
}

/** A run that waits for my yes: why, what changed in its plan, Approve and Remove. */
const ApprovalRow = ({
  line,
  run,
  context,
  onRemove,
}: {
  readonly line: WaitingLine
  readonly run: RunSummary | undefined
  readonly context: ReasonContext
  readonly onRemove: (id: string) => void
}) => {
  const t = useT(RunsWebMessages)
  const seen = useAtomValue(seenOfAtom(line.id))
  const approve = useApprove()
  const mine = seen?.get(line.id)
  return (
    <div className="flex flex-col">
      <QueueRow
        id={line.id}
        run={run}
        mark={runMarkOf({ status: "queued", waitingForMe: true })}
        why={<ReasonLine id={line.id} reasons={line.reasons} context={context} />}
        controls={
          <>
            <AloneAgainButton
              run={run}
              approve={mine === undefined ? false : () => approve([{ id: line.id, seen: mine }])}
            />
            <Button
              size="sm"
              variant="primary"
              shortcut="Shift+Enter"
              pending={mine === undefined}
              onClick={() => void approve(mine === undefined ? [] : [{ id: line.id, seen: mine }])}
            >
              {t("queue.approve")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onRemove(line.id)}>
              {t("queue.remove")}
            </Button>
          </>
        }
      />
      {line.changes.length === 0 ? null : (
        <div className="pb-3 pl-12">
          <PlanChanges changes={line.changes} />
        </div>
      )}
    </div>
  )
}

/** A time a move changed: the old one, an arrow, the new one; `sooner` or `later`, never by color alone. */
const ShiftedTime = ({ shift }: { readonly shift: Shift }) => {
  const t = useT(RunsWebMessages)
  const Arrow = shift.way === "sooner" ? ArrowUp : ArrowDown
  return (
    <span
      data-shift={shift.way}
      className="flex items-center gap-1 text-small font-medium whitespace-nowrap text-primary tabular-nums"
    >
      <span className="sr-only">{t("queue.startsAround")} </span>
      {t("queue.shift", { from: shift.from, to: shift.to })}
      <Arrow aria-hidden className="size-3.5 shrink-0" />
      <span className="sr-only"> {t(shift.way === "sooner" ? "queue.sooner" : "queue.later")}</span>
    </span>
  )
}

/** What a line of Up next shows while I move it, or just after: its place, time and change. */
interface LineNow {
  readonly position: number
  readonly expected: Expected | undefined
  readonly shift: Shift | undefined
  /** Why moving it changes nothing, while it is the one lifted. */
  readonly standstill: Text | null
}

const HOUR = 3_600_000

/**
 * Not before: the moment a run up next starts no sooner than, typed in the browser's zone. It keeps
 * its turn (`SetRunStart { NotBefore }`); the next whole hour is offered first.
 */
const NotBeforeDialog = ({
  id,
  name,
  open,
  onOpenChange,
}: {
  readonly id: string
  readonly name: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const t = useT(RunsWebMessages)
  const field = useId()
  const set = useAtomSet(setRunStartAtom, { mode: "promiseExit" })
  const [typed, setTyped] = useState(() =>
    localInputOf(Math.ceil((serverNow() + HOUR) / HOUR) * HOUR),
  )
  const [pending, setPending] = useState(false)
  const at = atOfLocalInput(typed)
  const valid = at !== null && at > serverNow()
  const submit = async () => {
    if (at === null || !valid) return
    setPending(true)
    const exit = await set({ payload: { id, start: { _tag: "NotBefore", at } } })
    setPending(false)
    tell(exit, t("queue.notBeforeSet"))
    if (Exit.isSuccess(exit)) onOpenChange(false)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t("queue.notBeforeTitle", { name })}
      description={t("queue.notBeforeHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("queue.notBeforeCancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={!valid}
            onClick={() => void submit()}
          >
            {t("queue.notBeforeSave")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label htmlFor={field} className="text-body font-medium text-primary">
          {t("queue.notBefore")}
        </label>
        <Input
          id={field}
          type="datetime-local"
          className="w-60"
          invalid={!valid}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {valid ? null : <p className="text-small text-danger">{t("queue.notBeforeInvalid")}</p>}
      </form>
    </Dialog>
  )
}

/**
 * A run up next: its grip, its place, why it waits, around when it starts (and how a move changes
 * it); Retry when its target is mute; its menu (`a`): the moves, Start now, Not before, Remove.
 */
const UpNextRow = ({
  line,
  now,
  run,
  context,
  sort,
  onStart,
  onRemove,
}: {
  readonly line: WaitingLine
  readonly now: LineNow
  readonly run: RunSummary | undefined
  readonly context: ReasonContext
  readonly sort: RowSort | undefined
  readonly onStart: (line: WaitingLine) => void
  readonly onRemove: (id: string) => void
}) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const retry = useAtomSet(setRunStartAtom, { mode: "promiseExit" })
  const [notBefore, setNotBefore] = useState(false)
  const mute = line.reasons.some((reason: HoldReason) => reason._tag === "Unreachable")
  const time = heldByMe(line.reasons) ? null : now.shift !== undefined ? (
    <ShiftedTime shift={now.shift} />
  ) : now.expected?._tag === "At" ? (
    <ExpectedTime at={now.expected.at} what="starts" />
  ) : now.expected?._tag === "Mine" ? null : (
    <ExpectedTime at={null} what="starts" />
  )
  const startable = canStartNow(line.reasons)
  const name = run === undefined ? line.id : show(run.label)
  const menu: ReadonlyArray<MenuEntry> = [
    ...(sort?.menu ?? []),
    {
      key: "start",
      label: t("queue.startNow"),
      icon: Play,
      shortcut: "N",
      onSelect: () => onStart(line),
      ...(startable
        ? {}
        : {
            disabledReason: line.reasons.some((reason) => reason._tag === "Approval")
              ? t("queue.startNowHere")
              : t("queue.startNowMissing"),
          }),
    },
    {
      key: "notBefore",
      label: t("queue.notBefore"),
      icon: CalendarClock,
      onSelect: () => setNotBefore(true),
    },
    {
      key: "remove",
      label: t("queue.remove"),
      shortcut: "Backspace",
      tone: "danger",
      onSelect: () => onRemove(line.id),
    },
  ]
  return (
    <QueueRow
      id={line.id}
      run={run}
      handle={sort?.handle}
      mark={runMarkOf({ status: "queued" })}
      position={now.position}
      why={
        now.standstill !== null ? (
          <span className="min-w-0 truncate">
            <TextView text={now.standstill} />
          </span>
        ) : line.reasons.length === 0 ? (
          t("queue.starting")
        ) : (
          <ReasonLine id={line.id} reasons={line.reasons} context={context} />
        )
      }
      time={time}
      actions={
        <>
          <Menu
            align="end"
            aria-label={t("queue.actions", { name })}
            items={menu}
            trigger={
              <IconButton
                icon={Ellipsis}
                size="sm"
                label={t("queue.actions", { name })}
                shortcut="A"
                data-actions=""
              />
            }
          />
          {notBefore ? (
            <NotBeforeDialog id={line.id} name={name} open onOpenChange={setNotBefore} />
          ) : null}
        </>
      }
      controls={
        mute ? (
          <Button
            size="sm"
            variant="secondary"
            icon={RotateCcw}
            onClick={async () =>
              tell(
                await retry({ payload: { id: line.id, start: { _tag: "InTurn" } } }),
                t("queue.retried"),
              )
            }
          >
            {t("queue.retry")}
          </Button>
        ) : undefined
      }
    />
  )
}

/**
 * The keys of a focused line of the queue: `n` Start now, `Shift+Enter` Approve, `Backspace`
 * Remove. Read before the list's own (`Shift+Enter` is not its `Enter`).
 */
const rowKeysOf =
  (on: {
    readonly start?: (id: string) => void
    readonly approve?: (id: string) => void
    readonly remove: (id: string) => void
  }) =>
  (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLElement)) return
    const id = event.target.getAttribute("data-list-key")
    if (id === null || event.metaKey || event.ctrlKey || event.altKey) return
    const run =
      event.key === "Backspace" && !event.shiftKey
        ? on.remove
        : event.key === "n" && !event.shiftKey
          ? on.start
          : event.key === "Enter" && event.shiftKey
            ? on.approve
            : undefined
    if (run === undefined) return
    event.preventDefault()
    event.stopPropagation()
    run(id)
  }

/** The moved order: `ids` without `moving`, then them at `index`. */
const orderAfter = (
  ids: ReadonlyArray<string>,
  moving: ReadonlyArray<string>,
  index: number,
): ReadonlyArray<string> => {
  const rest = ids.filter((id) => !moving.includes(id))
  return [...rest.slice(0, index), ...moving, ...rest.slice(index)]
}

/** What the forecast says of a moved order: its times, how they changed, the moved view. */
interface Played {
  readonly at: number
  /** The order of the entries of Up next (their keys) it plays. */
  readonly order: ReadonlyArray<string>
  readonly moved: QueueView
  readonly expected: ReadonlyMap<string, Expected>
  readonly shifts: ReadonlyMap<string, Shift>
}

/**
 * Plays the forecast again on `order`, an order of the entries `entries` of Up next (by key) that
 * one move made: a folded batch moves all its runs.
 */
const playOf = (
  view: QueueView,
  entries: ReadonlyArray<UpNextEntry>,
  order: ReadonlyArray<string>,
) => {
  const at = serverNow()
  const before = forecast(view.state, view.typicalMs, at)
  const keys = entries.map((entry) => entry.key)
  const move = moveOf(keys, order)
  const runs =
    move === null
      ? null
      : entryMoveOf(entries, move.ids, move.to._tag === "After" ? move.to.run : null)
  const moved = runs === null ? view : previewOf(view, runs.ids, runs.to)
  const expected = runs === null ? before : forecast(moved.state, view.typicalMs, at)
  return { at, order, moved, expected, shifts: shiftsOf(before, expected) } satisfies Played
}

/** "Review · 12 merge requests": a folded batch's action and how many targets it has, in words. */
const useBatchTitle = (
  entry: Extract<UpNextEntry, { readonly _tag: "Batch" }>,
  run: RunSummary | undefined,
): string => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const [target] = run === undefined ? [] : Object.values(run.targets).flat()
  const kind = useAtomValue(targetKindAtom(target?.kind ?? ""))
  const { done, working, waiting } = entry.counts
  return t("queue.batch", {
    action: run === undefined ? "…" : show(run.label),
    targets: t("queue.batchTargets", {
      n: done + working + waiting,
      kind: kind === null ? "" : show(kind.plural).toLowerCase(),
    }),
    done,
    working,
    waiting,
  })
}

/** A batch folded into one line of Up next: how far it went, its time, moved whole. */
const BatchRow = ({
  entry,
  now,
  run,
  sort,
}: {
  readonly entry: Extract<UpNextEntry, { readonly _tag: "Batch" }>
  readonly now: LineNow
  readonly run: RunSummary | undefined
  readonly sort: RowSort | undefined
}) => {
  const t = useT(RunsWebMessages)
  const title = useBatchTitle(entry, run)
  const [first] = entry.lines
  const time =
    first === undefined || heldByMe(first.reasons) ? null : now.shift !== undefined ? (
      <ShiftedTime shift={now.shift} />
    ) : now.expected?._tag === "At" ? (
      <ExpectedTime at={now.expected.at} what="starts" />
    ) : now.expected?._tag === "Mine" ? null : (
      <ExpectedTime at={null} what="starts" />
    )
  return (
    <QueueRow
      id={first?.id ?? entry.key}
      run={run}
      title={title}
      showTarget={false}
      handle={sort?.handle}
      mark={runMarkOf({ status: "queued" })}
      position={now.position}
      why={t("queue.batchWhy", { n: entry.lines.length })}
      time={time}
      actions={
        sort === undefined || sort.menu.length === 0 ? undefined : (
          <Menu
            align="end"
            aria-label={t("queue.actions", { name: title })}
            items={sort.menu}
            trigger={
              <IconButton
                icon={Ellipsis}
                size="sm"
                label={t("queue.actions", { name: title })}
                shortcut="A"
                data-actions=""
              />
            }
          />
        )
      }
    />
  )
}

/**
 * Up next, a list I put in order: by its grips, `Alt+↑` / `Alt+↓` or its lines' menus. While a
 * line is lifted the forecast plays again on the order under it: the times that change show the
 * old one, an arrow and the new one; `Esc` puts everything back, dropping saves. Just after a move,
 * the changed times stay marked three seconds. More than three neighbours of one batch fold into
 * one line (`groupsOf`), which moves them all.
 */
const UpNextList = ({
  view,
  lines,
  byId,
  context,
  stale,
}: {
  readonly view: QueueView
  readonly lines: ReadonlyArray<WaitingLine>
  readonly byId: ReadonlyMap<string, RunSummary>
  readonly context: ReasonContext
  readonly stale: boolean
}) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const move = useAtomSet(moveRunsAtom, { mode: "promiseExit" })
  const removing = useAtomValue(removingAtom)
  const remove = useRemove()
  const { start, dialog } = useStartNow(context)
  const shown = lines.filter((line) => !removing.has(line.id))
  const entries = groupsOf(shown, [...byId.values()])
  const keys = entries.map((entry) => entry.key)
  const [preview, setPreview] = useState<ReadonlyArray<string> | null>(null)
  const [lifted, setLifted] = useState<string | null>(null)
  const [recent, setRecent] = useState<Played | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const key = keys.join(",")
  // `key` is the entries, as text: the same entries give the same play.
  const played = useMemo(
    () => (preview === null ? null : playOf(view, entries, preview)),
    [preview, view, key],
  )

  const nowOf = (entry: UpNextEntry): LineNow => {
    const order = played?.order ?? recent?.order ?? keys
    const [id] = idsOfEntry(entry)
    const lineId = id ?? entry.key
    const shift = played?.shifts.get(lineId) ?? recent?.shifts.get(lineId)
    const standstill =
      played !== null &&
      entry._tag === "Line" &&
      lifted === entry.key &&
      played.order.indexOf(entry.key) !== keys.indexOf(entry.key)
        ? standstillOf(played.moved, lineId, shift, played.at)
        : null
    const first = entry._tag === "Line" ? entry.line : entry.lines[0]
    return {
      position: order.indexOf(entry.key) + 1,
      expected: played?.expected.get(lineId) ?? recent?.expected.get(lineId) ?? first?.expected,
      shift,
      standstill: standstill === null ? null : standstillText(standstill, context.labelOf),
    }
  }

  /** Keeps the times a move changed marked a while; `null` clears them. */
  const mark = (next: Played | null) => {
    clearTimeout(timer.current)
    setRecent(next)
    if (next !== null) timer.current = setTimeout(() => setRecent(null), MARKED_MS)
  }

  const onMove = async (moving: ReadonlyArray<string>, to: MovedTo): Promise<Text | null> => {
    mark(playOf(view, entries, orderAfter(keys, moving, to.index)))
    const runs = entryMoveOf(entries, moving, to.before)
    const exit = await move({ payload: { ids: runs.ids, to: runs.to } })
    if (Exit.isSuccess(exit)) return null
    mark(null)
    // Refused: the gate says why; anything else, Daive did not answer.
    return Predicate.isTagged(Cause.squash(exit.cause), "Refused")
      ? causeTextOf(exit.cause)
      : RunsWebMessages.text("queue.notMoved")
  }

  /** The line of the entry `key`, when it is one run: Start now and Remove act on it alone. */
  const lineOf = (key: string): WaitingLine | undefined => {
    const entry = entries.find((one) => one.key === key)
    return entry?._tag === "Line" ? entry.line : undefined
  }

  return (
    <div
      onKeyDownCapture={rowKeysOf({
        start: (id) => {
          const line = lineOf(id)
          if (line !== undefined) void start(line)
        },
        remove: (id) => {
          if (lineOf(id) !== undefined) remove(id)
        },
      })}
    >
      <List
        aria-label={t("queue.upNext")}
        items={entries}
        getKey={(entry) => entry.key}
        onOpen={(entry) => {
          const [id] = idsOfEntry(entry)
          if (id !== undefined) navigate(runRoute(id))
        }}
        sortable={{
          nameOf: (entry) => {
            const [id] = idsOfEntry(entry)
            const run = id === undefined ? undefined : byId.get(id)
            const name = run === undefined ? (id ?? entry.key) : show(run.label)
            return entry._tag === "Line"
              ? name
              : t("queue.batchName", { name, n: entry.lines.length })
          },
          onMove,
          onPreview: (order) => {
            setPreview(order)
            if (order === null) setLifted(null)
          },
          announce: (id, order) => {
            setLifted(id)
            const entry = entries.find((one) => one.key === id)
            const [first] = entry === undefined ? [] : idsOfEntry(entry)
            const expected =
              first === undefined ? undefined : playOf(view, entries, order).expected.get(first)
            return expected?._tag === "At" ? t("queue.announce", { at: expected.at }) : null
          },
          disabled: stale ? t("queue.offline") : undefined,
        }}
        renderRow={(entry, { sort }) =>
          entry._tag === "Line" ? (
            <UpNextRow
              line={entry.line}
              now={nowOf(entry)}
              run={byId.get(entry.line.id)}
              context={context}
              sort={sort}
              onStart={(one) => void start(one)}
              onRemove={remove}
            />
          ) : (
            <BatchRow
              entry={entry}
              now={nowOf(entry)}
              run={byId.get(entry.lines[0]?.id ?? "")}
              sort={sort}
            />
          )
        }
      />
      {dialog}
    </div>
  )
}

/** The pauses of the queue, saved at once: everything (`runs.paused`) or what starts alone. */
const usePauses = (preferences: Preferences | null) => {
  const t = useT(RunsWebMessages)
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const set = async (which: "all" | "alone", paused: boolean) => {
    if (preferences === null) return
    const exit = await save({
      payload: {
        patch:
          which === "all"
            ? { runs: { ...preferences.runs, paused } }
            : // Resume lifts the hold until a time too.
              {
                automations: {
                  ...preferences.automations,
                  paused,
                  pausedUntil: paused ? preferences.automations.pausedUntil : null,
                },
              },
      },
    })
    if (Exit.isFailure(exit)) toast({ tone: "danger", title: t("queue.pauseFailed") })
  }
  return {
    all: preferences?.runs.paused ?? false,
    alone: preferences?.automations.paused ?? false,
    set,
  }
}

/** `4 at once ▾`: how many runs work at the same time, typed and saved in a popover. */
const AtOnce = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(RunsWebMessages)
  const id = useId()
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState(String(preferences.runs.atOnce))
  const [pending, setPending] = useState(false)
  const value = Number(typed)
  const valid = Number.isInteger(value) && value >= RUNS_AT_ONCE.min && value <= RUNS_AT_ONCE.max
  const submit = async () => {
    if (!valid) return
    setPending(true)
    const exit = await save({
      payload: { patch: { runs: { ...preferences.runs, atOnce: value } } },
    })
    setPending(false)
    if (Exit.isFailure(exit)) toast({ tone: "danger", title: t("queue.atOnceFailed") })
    else setOpen(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setTyped(String(preferences.runs.atOnce))
      }}
      align="end"
      className="w-72"
      aria-label={t("queue.atOnceField")}
      trigger={
        <Button size="sm" variant="ghost" iconEnd={ChevronDown}>
          {t("queue.atOnce", { n: preferences.runs.atOnce })}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-2 p-3"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label htmlFor={id} className="text-body font-medium text-primary">
          {t("queue.atOnceField")}
        </label>
        <p className="text-small text-secondary">{t("queue.atOnceHelp")}</p>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={RUNS_AT_ONCE.min}
            max={RUNS_AT_ONCE.max}
            size="sm"
            className="w-20"
            invalid={!valid}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" size="sm" variant="primary" pending={pending} disabled={!valid}>
            {t("queue.atOnceSave")}
          </Button>
        </div>
        {valid ? null : (
          <p className="text-small text-danger">
            {t("queue.atOnceInvalid", { min: RUNS_AT_ONCE.min, max: RUNS_AT_ONCE.max })}
          </p>
        )}
      </form>
    </Popover>
  )
}

/**
 * The queue's controls in the header of `/runs`: `4 at once ▾` and `Pause ▾` (`Everything`, `Only
 * what starts alone`); `p` pauses or resumes everything.
 */
export const QueueControls = () => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(preferencesAtom)
  const preferences = AsyncResult.isSuccess(result) ? result.value : null
  const pauses = usePauses(preferences)
  useShortcut(
    {
      id: "runs.pause",
      keys: ["p"],
      scope: "list",
      group: RunsWebMessages.text("queue.shortcutGroup"),
      label: RunsWebMessages.text("queue.shortcutPause"),
      run: () => void pauses.set("all", !pauses.all),
    },
    [preferences],
  )
  if (preferences === null) return null
  const paused = pauses.all || pauses.alone
  return (
    <>
      <AtOnce preferences={preferences} />
      <Menu
        align="end"
        aria-label={t("queue.pause")}
        items={[
          {
            key: "all",
            label: t("queue.pauseEverything"),
            shortcut: "P",
            checked: pauses.all,
            onSelect: () => void pauses.set("all", !pauses.all),
          },
          {
            key: "alone",
            label: t("queue.pauseAlone"),
            checked: pauses.alone,
            onSelect: () => void pauses.set("alone", !pauses.alone),
          },
        ]}
        trigger={
          <Button
            size="sm"
            variant="secondary"
            icon={paused ? CirclePause : Pause}
            iconEnd={ChevronDown}
          >
            {paused ? t("queue.pausedButton") : t("queue.pause")}
          </Button>
        }
      />
    </>
  )
}

/** The banner of a pause, with `Resume`. */
const PausedBanner = ({
  which,
  until = null,
}: {
  readonly which: "all" | "alone"
  /** What starts alone is held until then, not paused. */
  readonly until?: number | null
}) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(preferencesAtom)
  const pauses = usePauses(AsyncResult.isSuccess(result) ? result.value : null)
  return (
    <Banner
      tone="neutral"
      icon={CirclePause}
      actions={
        <Button
          size="sm"
          variant="secondary"
          icon={Play}
          onClick={() => void pauses.set(which, false)}
        >
          {t("queue.resume")}
        </Button>
      }
    >
      {which === "all"
        ? t("queue.paused")
        : until === null
          ? t("queue.alonePaused")
          : t("queue.aloneHeld", { at: until })}
    </Banner>
  )
}

/** The three sections of a queue read at least once; greyed while it cannot be read again. */
const Sections = ({ view, stale }: { readonly view: QueueView; readonly stale: boolean }) => {
  const t = useT(RunsWebMessages)
  const sections = useQueueSections(view)
  const { byId, context } = useRunsById()
  const approve = useApprove()
  const remove = useRemove()
  const removing = useAtomValue(removingAtom)
  const approval = sections?.approval.filter((line) => !removing.has(line.id)) ?? []
  const pending = approval.filter((line) => line.changes.length === 0)
  const seen = useAtomValue(seenOfAtom(pending.map((line) => line.id).join(",")))
  const every = useAtomValue(seenOfAtom(approval.map((line) => line.id).join(",")))
  if (sections === null) return null
  const { working, upNext } = sections
  if (working.length === 0 && approval.length === 0 && upNext.length === 0) return null
  const open = (line: { readonly id: string }) => navigate(runRoute(line.id))
  const approveOne = (id: string) => {
    const one = every?.get(id)
    if (one !== undefined) void approve([{ id, seen: one }])
  }
  return (
    <div
      aria-busy={stale}
      className={`flex flex-col gap-4 ${stale ? "pointer-events-none opacity-60" : ""}`}
    >
      {!view.ready ? (
        <Banner tone="neutral" icon={Hourglass}>
          {t("queue.notReady")}
        </Banner>
      ) : sections.paused ? (
        <PausedBanner which="all" />
      ) : sections.alonePaused ? (
        <PausedBanner which="alone" until={sections.alonePausedUntil} />
      ) : null}
      {working.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <SectionTitle
            title={t("queue.working")}
            count={t("queue.taken", { n: sections.taken, of: sections.atOnce })}
          />
          <List
            aria-label={t("queue.working")}
            items={working}
            getKey={(line) => line.id}
            onOpen={open}
            renderRow={(line) => <WorkingRow line={line} run={byId.get(line.id)} />}
          />
        </section>
      )}
      {approval.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <SectionTitle
            title={t("queue.approval")}
            count={String(approval.length)}
            right={
              pending.length === 0 ? undefined : (
                <Button
                  size="sm"
                  variant="secondary"
                  pending={seen === null}
                  onClick={() =>
                    void approve(
                      pending.flatMap((line) => {
                        const one = seen?.get(line.id)
                        return one === undefined ? [] : [{ id: line.id, seen: one }]
                      }),
                    )
                  }
                >
                  {t("queue.approveAll")}
                </Button>
              )
            }
          />
          <div onKeyDownCapture={rowKeysOf({ approve: approveOne, remove })}>
            <List
              aria-label={t("queue.approval")}
              items={approval}
              getKey={(line) => line.id}
              onOpen={open}
              renderRow={(line) => (
                <ApprovalRow
                  line={line}
                  run={byId.get(line.id)}
                  context={context}
                  onRemove={remove}
                />
              )}
            />
          </div>
        </section>
      )}
      <section className="flex flex-col gap-1">
        <SectionTitle
          title={t("queue.upNext")}
          count={String(upNext.filter((line) => !removing.has(line.id)).length)}
          right={
            sections.doneAt === null || upNext.length === 0 ? undefined : (
              <span className="text-small text-secondary tabular-nums">
                {t("queue.doneAround", { at: sections.doneAt })}
              </span>
            )
          }
        />
        {upNext.every((line) => removing.has(line.id)) ? (
          <p className="px-1 text-small text-secondary">{t("queue.empty")}</p>
        ) : (
          <UpNextList view={view} lines={upNext} byId={byId} context={context} stale={stale} />
        )}
      </section>
    </div>
  )
}

/**
 * The queue, at the top of `/runs`: what was cut by a restart, then Working, Needs my go-ahead and
 * Up next, each line saying why it waits and around when it starts. Nothing when nothing works
 * nor waits.
 */
export const QueueBlock = () => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(queueAtom)
  const retry = useAtomRefresh(queueAtom)
  if (AsyncResult.isInitial(result)) {
    return (
      <div aria-hidden className="flex flex-col gap-1">
        <SectionTitle title={t("queue.upNext")} count="" />
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </div>
    )
  }
  const previous = AsyncResult.isSuccess(result)
    ? Option.some(result.value)
    : Option.map(result.previousSuccess, (one) => one.value)
  const failed = AsyncResult.isFailure(result)
  return (
    <section aria-label={t("queue.label")} className="flex flex-col gap-4">
      <CutByRestart />
      {failed ? (
        <ErrorState
          size="section"
          title={t("queue.loadFailed")}
          message={<TextView text={causeTextOf(result.cause)} />}
          onRetry={retry}
        />
      ) : null}
      {Option.isNone(previous) ? null : <Sections view={previous.value} stale={failed} />}
    </section>
  )
}
