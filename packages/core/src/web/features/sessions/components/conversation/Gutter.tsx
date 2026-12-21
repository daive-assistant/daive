import { plainLine } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { runAtom, useShortcut } from "@daive/sdk/web"
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { memo, type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react"
import { conversationAtom, sessionTasksAtom } from "../../data/sessions.ts"
import { agentLabelsAtom, taskNameOf, threadsAtom, ticksAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type GutterPiece,
  type Lane,
  nextThread,
  piecesOf,
  runOfThread,
  type Thread,
  type Tick,
  threadsAt,
  tickAt,
} from "../../model/threads.ts"

/** Where each lane runs in the margin, px from its left: Claude's at 8, then 20, 32 and 44. */
const LANE_X: Readonly<Record<Lane, number>> = { 1: 20, 2: 32, 3: 44 }
const TRUNK_X = 8

/** How tall the curve of a start or an end is, at the top of its row, px. */
const CURVE = 20

/** The width a lane's hit box takes around its line, px. */
const HIT = 12

/** A thread's tone: the tone of `working` while it lives, the strong line once it ended. */
const toneOf = (live: boolean) => (live ? "bg-working-dot" : "bg-strong")
const strokeOf = (live: boolean) => (live ? "stroke-working-dot" : "stroke-strong")

/** The curve of a thread leaving Claude's line (`out`) or coming back to it, in the lane's box. */
const Curve = ({
  x,
  out,
  live,
}: {
  readonly x: number
  readonly out: boolean
  readonly live: boolean
}) => {
  const left = x - HIT / 2
  const path = out
    ? `M ${TRUNK_X} 0 C ${TRUNK_X} 14, ${x} 6, ${x} ${CURVE}`
    : `M ${x} 0 C ${x} 14, ${TRUNK_X} 6, ${TRUNK_X} ${CURVE}`
  return (
    <svg
      aria-hidden
      width={56}
      height={CURVE}
      viewBox={`0 0 56 ${CURVE}`}
      className="pointer-events-none absolute top-0 overflow-visible"
      style={{ left: -left }}
    >
      <path d={path} fill="none" className={`${strokeOf(live)} [stroke-width:var(--thread-w)]`} />
    </svg>
  )
}

/** One lane's piece beside a row: its line, its curve at a start or an end, its ticks. */
const Piece = ({ piece, tail }: { readonly piece: GutterPiece; readonly tail: boolean }) => {
  const x = LANE_X[piece.lane]
  const bundle = piece.id === null
  // A line that lives pulses at its end, beside the last row; never with reduced motion.
  const tip = tail && piece.live ? "animate-pulse motion-reduce:animate-none" : ""
  const top = piece.starts ? CURVE : 0
  const line = piece.back ? null : piece.stops ? (
    <span
      className={`absolute w-px ${toneOf(piece.live)}`}
      style={{ left: HIT / 2 - 0.5, top, height: 12 }}
    />
  ) : bundle ? (
    <span
      className={`absolute bottom-0 border-l-[1.5px] border-dashed ${piece.live ? "border-working-dot" : "border-strong"} ${tip}`}
      style={{ left: HIT / 2 - 0.75, top }}
    />
  ) : (
    <span
      className={`absolute bottom-0 w-(--thread-w) ${toneOf(piece.live)} ${tip}`}
      style={{ left: `calc(${HIT / 2}px - var(--thread-w) / 2)`, top }}
    />
  )
  return (
    <span
      data-thread-seg={bundle ? undefined : (piece.id ?? undefined)}
      data-thread-bundle={bundle ? "" : undefined}
      className="absolute inset-y-0 cursor-pointer"
      style={{ left: x - HIT / 2, width: HIT }}
    >
      {piece.starts ? <Curve x={x} out live={piece.live} /> : null}
      {piece.back ? <Curve x={x} out={false} live={piece.live} /> : null}
      {line}
      {Array.from({ length: piece.ticks }, (_, index) => (
        <span
          key={index}
          className={`absolute size-[3px] rounded-full ${toneOf(true)}`}
          style={{ left: HIT / 2 - 1.5, top: top + 6 + index * 6 }}
        />
      ))}
      {bundle ? (
        <span className="absolute top-0 left-[13px] text-caption leading-none text-tertiary tabular-nums">
          {piece.count}
        </span>
      ) : null}
    </span>
  )
}

/**
 * The margin beside one row of the conversation, drawn from its code (`gutterOf`) alone: two
 * rows with the same code draw the same, and a row whose code did not change is not drawn again.
 * Wide (from 576 px of conversation), Claude's line, then three lanes, 56 px; narrower, a bar of
 * 14 px, drawn where a thread passes and absent elsewhere, the number of those that pass where one
 * starts. Its pieces are clicked, never read: the task's lines and `t` do the same for the keyboard
 * and a screen reader.
 */
export const Gutter = memo(function Gutter({
  code,
  head,
  tail,
}: {
  readonly code: string
  /** A message of mine starts here: a dot on Claude's line. */
  readonly head: boolean
  /** The last row: a thread that lives pulses at its end. */
  readonly tail: boolean
}) {
  const t = useT(SessionsWebMessages)
  const pieces = piecesOf(code)
  const count = pieces.reduce((sum, piece) => sum + piece.count, 0)
  const starts = pieces.some((piece) => piece.starts)
  const live = pieces.some((piece) => piece.live)
  return (
    <div className="absolute inset-y-0 left-0 w-3.5 [--thread-w:1.5px] @xl:w-14">
      <div aria-hidden className="absolute inset-0 hidden @xl:block">
        <span className="absolute inset-y-0 w-[1.5px] bg-strong" style={{ left: TRUNK_X - 0.75 }} />
        {head ? (
          <span
            className="absolute top-1.5 size-[7px] rounded-full bg-strong"
            style={{ left: TRUNK_X - 3.5 }}
          />
        ) : null}
        {pieces.map((piece) => (
          <Piece key={`${piece.lane}-${piece.id ?? "*"}`} piece={piece} tail={tail} />
        ))}
      </div>
      {count === 0 ? null : (
        <div className="absolute inset-0 @xl:hidden">
          <span
            aria-hidden
            data-thread-bundle=""
            className={`absolute inset-y-0 left-[5px] w-[3px] cursor-pointer ${toneOf(live)}`}
          />
          {starts ? (
            <button
              type="button"
              data-thread-bundle=""
              aria-label={t("threadsWorking", { count })}
              className="absolute top-0 left-0 w-3.5 rounded-sm bg-raised text-center text-caption leading-none text-secondary tabular-nums focus-visible:outline-2 focus-visible:outline-focus"
            >
              {count}
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
})

/** The thread under the pointer, and where its name shows, px in the conversation's box. */
interface Pointed {
  readonly id: string
  readonly top: number
  readonly left: number
}

/** A thread's name, in a tip beside the pointer. */
const NameTip = ({ label, pointed }: { readonly label: string; readonly pointed: Pointed }) => (
  <span
    role="tooltip"
    className="pointer-events-none absolute z-10 max-w-60 truncate rounded-md bg-tooltip px-2 py-1 text-caption text-tooltip-fg shadow-lg"
    style={{ top: pointed.top, left: pointed.left }}
  >
    {plainLine(label, 120)}
  </span>
)

/** The name of the thread of a task: its label, else its end line's. */
const TaskThreadLabel = ({
  session,
  pointed,
}: {
  readonly session: string
  readonly pointed: Pointed
}) => {
  const text = useText()
  const held = useAtomValue(sessionTasksAtom(session))
  const labels = useAtomValue(agentLabelsAtom(session))
  const conversation = useAtomValue(conversationAtom(session))
  const task = AsyncResult.isSuccess(held) ? held.value.tasks.get(pointed.id) : undefined
  const ended = AsyncResult.isSuccess(conversation)
    ? conversation.value.items.find(
        (item) => item.kind === "taskEnd" && item.event.task === pointed.id,
      )
    : undefined
  const label =
    task === undefined
      ? ended?.kind === "taskEnd"
        ? ended.event.label
        : null
      : text(taskNameOf(task, labels))
  return label === null ? null : <NameTip label={label} pointed={pointed} />
}

/** The name of the thread of a run Claude launched: the run's own label. */
const RunThreadLabel = ({ run, pointed }: { readonly run: string; readonly pointed: Pointed }) => {
  const text = useText()
  const result = useAtomValue(runAtom(run))
  return AsyncResult.isSuccess(result) ? (
    <NameTip label={text(result.value.label)} pointed={pointed} />
  ) : null
}

/** The name of a thread: its task's label, else its end line's; a run's label. */
const ThreadLabel = ({
  session,
  pointed,
}: {
  readonly session: string
  readonly pointed: Pointed
}) => {
  const run = runOfThread(pointed.id)
  return run === null ? (
    <TaskThreadLabel session={session} pointed={pointed} />
  ) : (
    <RunThreadLabel run={run} pointed={pointed} />
  )
}

/**
 * What the pointer and the focus do to the threads of the margin, for the whole conversation at
 * once (one listener, never one per row): over a thread, it takes 3 px on its whole length and
 * its name shows; on a task's line, the same width; a click opens its task, or the overview for a
 * bundle and the narrow margin. No row is drawn again: a rule of style does it.
 */
export const ThreadPointer = ({
  session,
  scope,
  content,
  onOpen,
  onOverview,
}: {
  readonly session: string
  /** The conversation's `data-threads`: the rule touches its own margin alone. */
  readonly scope: string
  readonly content: RefObject<HTMLElement | null>
  readonly onOpen: ((thread: Thread, tick: Tick | null) => void) | undefined
  readonly onOverview: (() => void) | undefined
}) => {
  const threads = useAtomValue(threadsAtom(session))
  // The ticks are read when I click, never listened to: a call of an agent draws nothing here.
  const registry = useContext(RegistryContext)
  const [pointed, setPointed] = useState<Pointed | null>(null)
  const [wide, setWide] = useState<string | null>(null)
  const latest = useRef({ threads, onOpen, onOverview, registry })
  latest.current = { threads, onOpen, onOverview, registry }
  useEffect(() => {
    const element = content.current
    if (element === null) return
    const box = element.parentElement?.parentElement ?? null
    const segmentOf = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>("[data-thread-seg]") : null
    const over = (event: PointerEvent) => {
      const segment = segmentOf(event.target)
      const id = segment?.dataset.threadSeg ?? null
      setWide(id)
      if (segment === null || id === null || box === null) {
        setPointed(null)
        return
      }
      const area = box.getBoundingClientRect()
      const at = segment.getBoundingClientRect()
      setPointed({
        id,
        top: Math.max(0, event.clientY - area.top - 28),
        left: at.right - area.left + 4,
      })
    }
    const out = (event: PointerEvent) => {
      if (segmentOf(event.relatedTarget) === null) {
        setWide(null)
        setPointed(null)
      }
    }
    const focus = (event: FocusEvent) => {
      const task =
        event.target instanceof Element
          ? (event.target.closest<HTMLElement>("[data-task]")?.dataset.task ?? null)
          : null
      setWide(task)
    }
    const blur = () => setWide(null)
    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const segment = segmentOf(event.target)
      const { threads: now, onOpen: open, onOverview: overview, registry: atoms } = latest.current
      if (segment !== null) {
        const thread = now.find((one) => one.id === segment.dataset.threadSeg)
        if (thread !== undefined && open !== undefined) {
          // The last call of its agent seen at the row I clicked, or before.
          const row = segment.closest<HTMLElement>("[data-row]")
          open(thread, tickAt(atoms.get(ticksAtom(session)), thread.id, rowEnd(row)))
        }
        return
      }
      if (event.target.closest("[data-thread-bundle]") !== null) overview?.()
    }
    element.addEventListener("pointerover", over)
    element.addEventListener("pointerout", out)
    element.addEventListener("focusin", focus)
    element.addEventListener("focusout", blur)
    element.addEventListener("click", click)
    return () => {
      element.removeEventListener("pointerover", over)
      element.removeEventListener("pointerout", out)
      element.removeEventListener("focusin", focus)
      element.removeEventListener("focusout", blur)
      element.removeEventListener("click", click)
    }
  }, [content, session])
  const rule =
    wide === null
      ? ""
      : `[data-threads="${cssString(scope)}"] [data-thread-seg="${cssString(wide)}"]{--thread-w:3px}`
  return (
    <>
      <style>{rule}</style>
      {pointed === null ? null : <ThreadLabel session={session} pointed={pointed} />}
    </>
  )
}

/** `text` inside a quoted string of a style rule. */
const cssString = (text: string) =>
  text.replace(/["\\\n]/g, (char) => (char === "\n" ? "\\a " : `\\${char}`))

/** The last `seq` a row holds (`data-last`); `null` for the row being written. */
const rowEnd = (row: HTMLElement | null): number | null =>
  row === null || row.dataset.last === "" || row.dataset.last === undefined
    ? null
    : Number(row.dataset.last)

/** Where I read in `box`: its middle. */
const READ_AT = 0.5

/**
 * `t` and `Shift+T` on the session's page: the next or the previous thread among those that pass
 * beside the row I read (the middle of the box), each press the one after the last opened.
 */
export const ThreadKeys = ({
  session,
  scroller,
  onOpen,
}: {
  readonly session: string
  readonly scroller: RefObject<HTMLElement | null>
  readonly onOpen: ((thread: Thread, tick: Tick | null) => void) | undefined
}) => {
  const threads = useAtomValue(threadsAtom(session))
  const registry = useContext(RegistryContext)
  const opened = useRef<string | null>(null)
  const go = useCallback(
    (step: 1 | -1) => {
      const box = scroller.current
      if (box === null || onOpen === undefined) return
      const area = box.getBoundingClientRect()
      const y = area.top + area.height * READ_AT
      let row: HTMLElement | null = null
      for (const one of box.querySelectorAll<HTMLElement>("[data-row]")) {
        const at = one.getBoundingClientRect()
        if (at.top > y) break
        row = one
        if (at.bottom > y) break
      }
      if (row === null) return
      const first = Number(row.dataset.first)
      const last = rowEnd(row)
      const next = nextThread(threadsAt(threads, first, last), opened.current, step)
      if (next === null) return
      opened.current = next.id
      onOpen(next, tickAt(registry.get(ticksAtom(session)), next.id, last))
    },
    [scroller, threads, onOpen, registry, session],
  )
  const any = threads.length > 0 && onOpen !== undefined
  useShortcut(
    {
      id: "core.sessionNextThread",
      keys: any ? ["t"] : [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("shortcutNextThread"),
      run: () => go(1),
    },
    [any, go],
  )
  useShortcut(
    {
      id: "core.sessionPreviousThread",
      keys: any ? ["shift+t"] : [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: SessionsWebMessages.text("shortcutPreviousThread"),
      run: () => go(-1),
    },
    [any, go],
  )
  return null
}
