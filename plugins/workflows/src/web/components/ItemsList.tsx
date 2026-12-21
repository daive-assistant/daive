import { type Text, textOf, type WorkState } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Button, SegmentedProgress, type Tone } from "@daive/sdk/ui"
import { type LaunchInput, StateMark, useHost } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { memo, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { type ItemAtoms, makeItemAtoms } from "../data/items.ts"
import { runHeadsAtom, stepAtom } from "../data/runs.ts"
import { type ItemRow, type ItemState, type ItemsShown, underItem } from "../model/items.ts"

/** How an item's state shows: the states of every thing of Daive, and a word of its own. */
const ITEM_MARK: Readonly<Record<ItemState, { readonly state: WorkState; readonly word?: Text }>> =
  {
    needsMe: { state: "needsMe" },
    failed: { state: "failed" },
    working: { state: "working" },
    waiting: { state: "waiting" },
    stopped: { state: "stopped" },
    done: { state: "done" },
    pending: { state: "held", word: WorkflowsMessages.text("items.pending") },
  }

/** The tone of an item's segment in the bar (its counts are written beside it). */
const ITEM_TONE: Readonly<Record<ItemState, Tone>> = {
  needsMe: "waiting",
  failed: "danger",
  working: "working",
  waiting: "working",
  stopped: "warning",
  done: "success",
  pending: "neutral",
}

/** What an item is, in a few words: its value as text, cut. */
const itemWords = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  const words = textOf(value as never)
    .replace(/\s+/g, " ")
    .trim()
  return words.length > 120 ? `${words.slice(0, 119)}…` : words
}

interface RowProps {
  readonly atoms: ItemAtoms
  readonly index: number
  /** Its value in a few words, once the list of items was read. */
  readonly label: string | null
  readonly selected: boolean
  readonly onOpen: (key: string) => void
  /** What `Try again` launches, for a failed item once the run ended; `null` otherwise. */
  readonly retry: LaunchInput | null
}

/**
 * One item: drawn again only when its own row changes (its atom notifies only then, and its
 * props are the same while the list moves), never because another item moved.
 */
const ItemRowView = memo(function ItemRowView({
  atoms,
  index,
  label,
  selected,
  onOpen,
  retry,
}: RowProps) {
  const t = useT(WorkflowsMessages)
  const host = useHost()
  const row: ItemRow = useAtomValue(atoms.row(index))
  const mark = ITEM_MARK[row.state]
  const told = row.error ?? row.detail
  return (
    <li
      data-item={index}
      data-state={row.state}
      className={`flex min-h-row items-center gap-3 px-3 py-1.5 text-small ${selected ? "bg-raised" : ""}`}
    >
      <span className="w-10 shrink-0 text-right font-mono text-mono-sm text-tertiary tabular-nums">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1 truncate text-primary">
        {label ?? t("items.item", { index: index + 1 })}
      </span>
      <StateMark state={mark.state} word={mark.word} size="sm" />
      {told === null ? null : (
        <span
          className={`max-w-[40%] truncate ${row.state === "failed" ? "text-danger" : "text-secondary"}`}
        >
          <TextView text={told} />
        </span>
      )}
      <span className="flex shrink-0 items-center gap-1">
        {retry !== null && (row.state === "failed" || row.state === "stopped") ? (
          <host.LaunchButton input={retry} label={WorkflowsMessages.text("run.tryAgain")} />
        ) : null}
        {row.key === null ? null : (
          <Button size="sm" variant="ghost" onClick={() => row.key !== null && onOpen(row.key)}>
            {t("bench.open")}
          </Button>
        )}
      </span>
    </li>
  )
})

/** The bar of the items: one segment per item, in its tone; the counts say the same in words. */
const ItemsBar = ({ atoms }: { readonly atoms: ItemAtoms }) => {
  const t = useT(WorkflowsMessages)
  const states = useAtomValue(atoms.states)
  const counts = useAtomValue(atoms.counts)
  return states.length === 0 ? null : (
    <SegmentedProgress
      segments={states.map((state) => ITEM_TONE[state])}
      label={t("run.progress", { done: counts.done, working: counts.working })}
      done={counts.done}
    />
  )
}

/**
 * The items of an `each` of a run (screen 3): a bar and the counts, then what needs me, what
 * failed and what works; the rest behind `Show the 96 done` and `Show all`. Each row is drawn by
 * its own atom: a list of 200 items that moves four times a second draws again only the rows
 * that moved, never a finished one.
 */
export const ItemsList = memo(function ItemsList({
  run,
  each,
  name,
  total,
  selected,
  onOpen,
  retry,
}: {
  readonly run: string
  /** The key of the `each` in the run's journal. */
  readonly each: string
  /** What its items are: `threads`. */
  readonly name: string
  /** How many items it froze. */
  readonly total: number
  /** The key of the step whose panel is open, if any. */
  readonly selected: string | null
  readonly onOpen: (key: string) => void
  /** What `Try again` launches for a failed item; `null` while the run goes on. */
  readonly retry: LaunchInput | null
}) {
  const t = useT(WorkflowsMessages)
  const atoms = useMemo(() => makeItemAtoms(runHeadsAtom(run), each, total), [run, each, total])
  const [shown, setShown] = useState<ItemsShown>("first")
  const order = useAtomValue(atoms.order(shown))
  const counts = useAtomValue(atoms.counts)
  const frozen = useAtomValue(stepAtom(run, each))
  const labels = useMemo((): ReadonlyArray<string | null> => {
    if (!AsyncResult.isSuccess(frozen)) return []
    const items = frozen.value.values.inputs?.items?.value
    return Array.isArray(items) ? items.map(itemWords) : []
  }, [frozen])
  if (total === 0) {
    return <p className="text-small text-secondary">{t("items.none")}</p>
  }
  return (
    <section aria-label={t("items.label", { name })} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-caption font-medium text-tertiary uppercase">{name}</h4>
        {counts.needsMe === 0 ? null : (
          <Badge tone="waiting">
            {t("items.needsMe")} {counts.needsMe}
          </Badge>
        )}
        {counts.failed === 0 ? null : (
          <Badge tone="danger">
            {t("items.failed")} {counts.failed}
          </Badge>
        )}
        {counts.working === 0 ? null : (
          <Badge tone="working">
            {t("items.working")} {counts.working}
          </Badge>
        )}
        <span className="flex-1" />
        {shown === "first" && counts.done > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => setShown("done")}>
            {t("items.showDone", { count: counts.done })}
          </Button>
        ) : null}
        {shown === "all" ? null : (
          <Button size="sm" variant="ghost" onClick={() => setShown("all")}>
            {t("items.showAll")}
          </Button>
        )}
      </div>
      <ItemsBar atoms={atoms} />
      {order.length === 0 ? null : (
        <ul className="flex flex-col divide-y divide-default rounded-lg border border-default">
          {order.map((index) => (
            <ItemRowView
              key={index}
              atoms={atoms}
              index={index}
              label={labels[index] ?? null}
              selected={selected !== null && underItem(selected, each, index)}
              onOpen={onOpen}
              retry={retry}
            />
          ))}
        </ul>
      )}
    </section>
  )
})
