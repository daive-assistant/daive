import { admit, type HoldReason, isSleeping, type WorkNode } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, type LucideIcon, Popover } from "@daive/sdk/ui"
import {
  DaiveClient,
  failureTextOf,
  hrefOf,
  markWordOf,
  sessionAtom,
  useHost,
  WorkRow,
  watchAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleSlash, Hourglass, Moon } from "lucide-react"
import type { ReactNode } from "react"
import { MultiplexMessages } from "../../messages.ts"
import { tileAtom } from "../data/tiles.ts"
import { heldWhyOf, startable, type WallTile } from "../model/roots.ts"

const M = MultiplexMessages

/** The queue's facts, read only while `Up next` is open: the gate says why each run is held. */
const queueAtom = watchAtom(DaiveClient, "WatchQueue", undefined)
/** Start now: past the places, the pause and the order (the queue's own button). */
const setRunStartAtom = DaiveClient.mutation("SetRunStart")
/** Wake now: a session Claude put to sleep starts its turn now. */
const wakeSessionAtom = DaiveClient.mutation("WakeSession")

const NO_REASONS: ReadonlyArray<HoldReason> = []

/** Why each held run waits, by its run's id, as the gate deduces it now; none while unread. */
const useReasons = (): ReadonlyMap<string, ReadonlyArray<HoldReason>> => {
  const queue = useAtomValue(queueAtom)
  if (!AsyncResult.isSuccess(queue)) return new Map()
  return admit(queue.value.state, Date.now()).held
}

/** One run held in the queue: its reason, and `Start now` unless it waits for my go-ahead. */
const HeldRow = ({
  node,
  reasons,
}: {
  readonly node: WorkNode
  readonly reasons: ReadonlyArray<HoldReason>
}) => {
  const t = useT(M)
  const host = useHost()
  const start = useAtomSet(setRunStartAtom, { mode: "promiseExit" })
  const run = node.id.slice("run:".length)
  return (
    <WorkRow
      kind={node.kind}
      mark={{ state: node.state, word: markWordOf({ state: node.state }), still: true }}
      title={node.title}
      detail={node.detail}
      why={heldWhyOf(reasons, node)}
      href={node.href === null ? null : hrefOf(node.href)}
      trailing={
        startable(reasons) ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              const exit = await start({
                payload: { id: run, start: { _tag: "Now", over: false } },
              })
              const failed = failureTextOf(exit)
              if (failed !== null) host.toast({ title: failed, tone: "danger" })
            }}
          >
            {t("startNow")}
          </Button>
        ) : null
      }
    />
  )
}

/** The runs held in the queue, each with why, and the way to the queue. */
const UpNext = ({ held }: { readonly held: ReadonlyArray<WorkNode> }) => {
  const t = useT(M)
  const reasons = useReasons()
  return (
    <div className="flex w-[440px] flex-col">
      {held.map((node) => (
        <HeldRow
          key={node.id}
          node={node}
          reasons={reasons.get(node.id.slice("run:".length)) ?? NO_REASONS}
        />
      ))}
      <a
        href={hrefOf("/runs")}
        className="mt-1 rounded-md px-2 py-1.5 text-small text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        {t("openQueue")}
      </a>
    </div>
  )
}

/** One tile that gave its seat back while it waits: `Wake now` when its session sleeps. */
const RestingRow = ({ tile }: { readonly tile: WallTile }) => {
  const t = useT(M)
  const host = useHost()
  const session = useAtomValue(sessionAtom(tile.session ?? "")) ?? null
  const wake = useAtomSet(wakeSessionAtom, { mode: "promiseExit" })
  const asleep = session !== null && isSleeping(session.sleep)
  return (
    <WorkRow
      kind={tile.id.startsWith("run:") ? "run" : "session"}
      mark={{ state: tile.state, word: markWordOf({ state: tile.state }), still: true }}
      title={tile.title}
      detail={tile.detail}
      why={tile.why}
      href={hrefOf(tile.href)}
      startedAt={tile.startedAt}
      trailing={
        asleep && session !== null ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              const failed = failureTextOf(await wake({ payload: { id: session.id } }))
              if (failed !== null) host.toast({ title: failed, tone: "danger" })
            }}
          >
            {t("wakeNow")}
          </Button>
        ) : null
      }
    />
  )
}

/** One tile taken off the wall, as a row, with `Put back`. */
const OffRow = ({
  id,
  onPutBack,
}: {
  readonly id: string
  readonly onPutBack: (id: string) => void
}) => {
  const t = useT(M)
  const tile = useAtomValue(tileAtom(id))
  if (tile === null) return null
  return (
    <WorkRow
      kind={id.startsWith("run:") ? "run" : "session"}
      mark={{
        state: tile.state,
        word: markWordOf({ state: tile.state, word: tile.word }),
        still: true,
      }}
      title={tile.title}
      detail={tile.detail}
      href={hrefOf(tile.href)}
      startedAt={tile.startedAt}
      endedAt={tile.endedAt}
      trailing={
        <Button size="sm" variant="secondary" onClick={() => onPutBack(id)}>
          {t("putBack")}
        </Button>
      }
    />
  )
}

/** One button of the shelf, its rows in a popover. */
const ShelfButton = ({
  icon,
  label,
  count,
  children,
}: {
  readonly icon: LucideIcon
  readonly label: string
  readonly count: number
  readonly children: ReactNode
}) =>
  count === 0 ? null : (
    <Popover
      side="top"
      align="start"
      trigger={
        <Button size="sm" variant="ghost" icon={icon}>
          {`${label} ${count}`}
        </Button>
      }
    >
      {children}
    </Popover>
  )

/**
 * The line under the wall, 36 px, absent when it is empty: `Up next`, the runs the queue holds
 * (why, `Start now`, the way to the queue); `Asleep`, what gave its seat back while it waits on
 * something else than me (`Wake now` for a session asleep), which takes the same seat back when it
 * wakes if it is free; `Off the wall`, what I took off, each with `Put back`.
 */
export const Shelf = ({
  held,
  resting,
  off,
  onPutBack,
}: {
  /** The runs the queue holds. */
  readonly held: ReadonlyArray<WorkNode>
  /** The tiles that wait on something else than me past their doze. */
  readonly resting: ReadonlyArray<WallTile>
  /** What I took off the wall that Daive still holds. */
  readonly off: ReadonlyArray<string>
  readonly onPutBack: (id: string) => void
}) => {
  const t = useT(M)
  if (held.length === 0 && resting.length === 0 && off.length === 0) return null
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t border-subtle px-2">
      <ShelfButton icon={Hourglass} label={t("upNext")} count={held.length}>
        <UpNext held={held} />
      </ShelfButton>
      <ShelfButton icon={Moon} label={t("asleep")} count={resting.length}>
        <div className="flex w-[420px] flex-col">
          {resting.map((tile) => (
            <RestingRow key={tile.id} tile={tile} />
          ))}
        </div>
      </ShelfButton>
      <ShelfButton icon={CircleSlash} label={t("off")} count={off.length}>
        <div className="flex w-[420px] flex-col">
          {off.map((id) => (
            <OffRow key={id} id={id} onPutBack={onPutBack} />
          ))}
        </div>
      </ShelfButton>
    </div>
  )
}
