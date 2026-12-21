import { parseWakeMessage, type Receipt, type Session, type Value } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { splitStable } from "@daive/sdk/ui/content"
import { useSeen, useSeenAtomValue, useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ArrowDown, ChevronRight, ChevronUp } from "lucide-react"
import {
  createContext,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { ReviewCard, ReviewsWebMessages } from "../../../reviews/index.ts"
import {
  parkedRequestAtom,
  requestKey,
  requestStateAtom,
  sessionCommandRunAtom,
  sessionFactsAtom,
  writingAtom,
  writingPlaceAtom,
} from "../../data/sessions.ts"
import { densityAtom, taskCallsAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type Item,
  isRequestTool,
  liveFrom,
  type RequestItem,
  SLEEP_CALL,
  type ToolItem,
} from "../../model/conversationModel.ts"
import {
  callOpenIn,
  type Density,
  type DensityPlace,
  type MeasuredRow,
  readRowOf,
  rowHolding,
  stepsFoldKey,
} from "../../model/densityModel.ts"
import { editedSoFar, lastTextOf, receiptFoldKey, showsReceipt } from "../../model/receiptModel.ts"
import { PARKED_KEY, type PendingState, stateOfItem } from "../../model/requests.ts"
import {
  ROWS_SHOWN,
  type Row,
  rowsOf,
  runKeysOf,
  type Shown,
  seqOfRow,
  showEarlier,
  shownParts,
  shownRows,
  showStart,
  type WritingPlace,
} from "../../model/rowsModel.ts"
import type { Thread, Tick } from "../../model/threads.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { AnswerBlock } from "./AnswerBlock.tsx"
import { LiveCommand, RanCommandCard } from "./Commands.tsx"
import { EventLetterLine } from "./EventLetterLine.tsx"
import {
  ConversationSession,
  foldsAtom,
  ShownHit,
  TurnDensity,
  useFold,
  useLineOpen,
  useOpenLine,
} from "./folds.tsx"
import { ThreadKeys, ThreadPointer } from "./Gutter.tsx"
import { ActionPrompt, AnswerEnd, Notice, ResultCard, UserMessage } from "./Messages.tsx"
import { PluginMessageLine } from "./PluginMessageLine.tsx"
import { ReceiptLine } from "./ReceiptLine.tsx"
import { RequestCard } from "./RequestCard.tsx"
import { Row as GutterRow } from "./Row.tsx"
import { RunReportLine } from "./RunReportLine.tsx"
import {
  type SessionActions,
  SessionActionsContext,
  SessionFactsContext,
  useSessionActions,
  useSessionFacts,
} from "./SessionActions.tsx"
import { CancelledWakeLine, SleepCallCard, WakeCard } from "./SleepCard.tsx"
import { StepsLine } from "./StepsLine.tsx"
import { TaskEndLine } from "./TaskEndLine.tsx"
import { TaskLine } from "./TaskLine.tsx"
import { RunHeader, ToolCard } from "./ToolCard.tsx"
import { TurnStatusIcon } from "./TurnLine.tsx"

const NO_RECEIPTS: ReadonlyArray<Receipt> = []

/** How close to the bottom still counts as "at the bottom", in pixels. */
const FOLLOW_SLACK = 48

/** How long after a wheel, a touch, a press or a key a scroll is mine. */
const USER_SCROLL_MS = 800

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "])

/** When the page last moved the conversation on purpose (a turn, a search hit): as mine. */
const movedAt = (element: HTMLElement) => Number(element.dataset.movedAt ?? 0)

/** Marks the scroll about to happen in `element` as asked for: the conversation stops following. */
export const markMoved = (element: HTMLElement | null) => {
  if (element !== null) element.dataset.movedAt = String(performance.now())
}

/** The row I read when the density changed: its turn, its first `seq`, how far under the view's top. */
interface Reading {
  readonly turn: string | null
  readonly seq: number
  readonly offset: number
}

const rowSpan = (row: HTMLElement) => ({
  first: Number(row.dataset.first),
  last: row.dataset.last === "" || row.dataset.last === undefined ? null : Number(row.dataset.last),
})

/** The row I read in `content`, scrolled in `box`: the first whose bottom is under its top. */
const readingIn = (box: HTMLElement | null, content: HTMLElement | null): Reading | null => {
  if (box === null || content === null) return null
  const viewTop = box.getBoundingClientRect().top
  const elements: Array<HTMLElement> = []
  const measured: Array<MeasuredRow> = []
  // Measured from the top until the one under the view's top: never the whole conversation.
  for (const row of content.querySelectorAll<HTMLElement>("[data-row]")) {
    const rect = row.getBoundingClientRect()
    elements.push(row)
    measured.push({ ...rowSpan(row), top: rect.top, bottom: rect.bottom })
    if (rect.bottom > viewTop) break
  }
  const at = readRowOf(measured, viewTop)
  const element = elements[at]
  const row = measured[at]
  if (element === undefined || row === undefined) return null
  return {
    turn: element.closest<HTMLElement>("[data-turn]")?.dataset.turn ?? null,
    seq: row.first,
    offset: row.top - viewTop,
  }
}

/**
 * Puts the row that now holds what I read (`reading`) where it stood: the row of its `seq`, or
 * the « steps » it folded into, else its turn.
 */
const keepReading = (box: HTMLElement | null, content: HTMLElement | null, reading: Reading) => {
  if (box === null || content === null) return
  const turn =
    reading.turn === null
      ? null
      : ([...content.querySelectorAll<HTMLElement>("[data-turn]")].find(
          (one) => one.dataset.turn === reading.turn,
        ) ?? null)
  const rows = [...(turn ?? content).querySelectorAll<HTMLElement>("[data-row]")]
  const element = rows[rowHolding(rows.map(rowSpan), reading.seq)] ?? turn
  if (element === null) return
  const delta =
    element.getBoundingClientRect().top - box.getBoundingClientRect().top - reading.offset
  if (Math.abs(delta) < 0.5) return
  markMoved(box)
  box.scrollTop += delta
}

/** Where a selection starts and ends, to know it again. */
const selectionOf = (selection: Selection | null) =>
  selection === null || selection.isCollapsed
    ? null
    : `${selection.anchorOffset}:${selection.focusOffset}:${selection.toString().length}`

/**
 * Whether my hand holds the conversation in `content`: a selection that starts in it, or the
 * mouse button pressed on it. While it does, the page does not move under it.
 */
export const selectionHeld = (content: RefObject<HTMLElement | null>, pressed: () => boolean) => {
  const inner = content.current
  if (inner === null) return false
  if (pressed()) return true
  const selection = document.getSelection()
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.anchorNode !== null &&
    inner.contains(selection.anchorNode)
  )
}

/**
 * Follows the bottom of `scroller` as its content grows, as long as I am there: scrolled up,
 * it stays put and says so; `toBottom` goes back and follows again. While my hand holds the text
 * (`held`: a selection, the mouse pressed on it) it stops following and says so (`held`), and
 * once I let go it goes on if I was following.
 */
export const useFollow = (
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  options: { readonly held?: (pressed: () => boolean) => boolean } = {},
) => {
  const [atBottom, setAtBottom] = useState(true)
  const [held, setHeld] = useState(false)
  const following = useRef(true)
  const holding = useRef(false)
  /** The selection that held it when I asked to go down anyway: it holds nothing more. */
  const ignored = useRef<string | null>(null)
  const isHeld = options.held
  useEffect(() => {
    const element = scroller.current
    const inner = content.current
    if (element === null) return
    // Only I leave the bottom: a scroll the browser makes as the content shrinks and grows again
    // (a card folding into its line) must not stop the following.
    let touched = 0
    let pressed = false
    const touch = () => {
      touched = performance.now()
    }
    const holdNow = () => {
      if (isHeld === undefined) return
      const now =
        isHeld(() => pressed) &&
        (pressed || selectionOf(document.getSelection()) !== ignored.current)
      if (now === holding.current) return
      holding.current = now
      setHeld(now)
      // Let go: back where I was following.
      if (!now && following.current) element.scrollTop = element.scrollHeight
    }
    // The scrollbar is the box itself; a click on a button inside is no scroll.
    const press = (event: PointerEvent) => {
      if (event.target === element) touch()
      else if (inner?.contains(event.target as Node) === true && event.button === 0) {
        pressed = true
        holdNow()
      }
    }
    const release = () => {
      if (!pressed) return
      pressed = false
      holdNow()
    }
    const selected = () => holdNow()
    const key = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || ["INPUT", "TEXTAREA"].includes(event.target.tagName))
      if (!typing && SCROLL_KEYS.has(event.key)) touch()
    }
    const onScroll = () => {
      const bottom = element.scrollHeight - element.scrollTop - element.clientHeight <= FOLLOW_SLACK
      if (bottom) following.current = true
      else if (performance.now() - Math.max(touched, movedAt(element)) < USER_SCROLL_MS) {
        following.current = false
      }
      setAtBottom(!following.current ? bottom : true)
    }
    element.addEventListener("scroll", onScroll, { passive: true })
    element.addEventListener("wheel", touch, { passive: true })
    element.addEventListener("touchmove", touch, { passive: true })
    element.addEventListener("pointerdown", press, { passive: true })
    element.addEventListener("keydown", key, { passive: true })
    window.addEventListener("pointerup", release, { passive: true })
    window.addEventListener("pointercancel", release, { passive: true })
    document.addEventListener("selectionchange", selected)
    return () => {
      element.removeEventListener("scroll", onScroll)
      element.removeEventListener("wheel", touch)
      element.removeEventListener("touchmove", touch)
      element.removeEventListener("pointerdown", press)
      element.removeEventListener("keydown", key)
      window.removeEventListener("pointerup", release)
      window.removeEventListener("pointercancel", release)
      document.removeEventListener("selectionchange", selected)
    }
  }, [scroller, content, isHeld])
  useLayoutEffect(() => {
    const element = scroller.current
    const inner = content.current
    if (element === null || inner === null) return
    const observer = new ResizeObserver(() => {
      if (following.current && !holding.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [scroller, content])
  const toBottom = (smooth = true) => {
    const element = scroller.current
    if (element === null) return
    following.current = true
    // Asked to go down: the selection stays, and holds the page no more.
    if (holding.current) {
      ignored.current = selectionOf(document.getSelection())
      holding.current = false
      setHeld(false)
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    element.scrollTo({ top: element.scrollHeight, behavior: reduce || !smooth ? "auto" : "smooth" })
  }
  return { atBottom, held, toBottom }
}

/** A block of an answer, marked when the search shows it. */
const Marked = ({ seq, children }: { readonly seq: number; readonly children: ReactNode }) => {
  const hit = useContext(ShownHit) === seq
  return (
    <div
      data-seq={seq}
      // Ringed when its match is not painted (a call's input, a folded part); painted, it is enough.
      className={
        hit
          ? "rounded-md ring-2 ring-focus/50 ring-offset-4 ring-offset-raised data-search-marked:ring-0 data-search-marked:ring-offset-0"
          : ""
      }
    >
      {children}
    </div>
  )
}

/** The prefix of the DOM ids of the conversation drawn: a call's row, named by its group's header. */
const RowIds = createContext("")

const NO_TASK_CALLS: ReadonlySet<string> = new Set()

/**
 * The calls of the conversation that started a task its session knows (`taskCallsAtom`): they
 * stand alone in every density and draw the task's line. The same set while none comes or goes.
 */
const TaskCalls = createContext<ReadonlySet<string>>(NO_TASK_CALLS)

/** No request: nothing stands. */
const NO_REQUEST: PendingState = { state: "closed", request: null }

/**
 * A call that stands on its own line: its request's card while the request waits (a question or a
 * plan is its card: the call line would say it twice), else its line, its answer under it.
 */
const ToolRow = ({
  item,
  ended,
  open,
  onToggle,
}: {
  readonly item: ToolItem
  readonly ended: boolean
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const session = useContext(ConversationSession)
  const task = useContext(TaskCalls).has(item.use.id)
  const request = item.request
  const pending = useRequestState(session, request)
  const state = request === null ? null : stateOfItem(request, pending)
  const waits = state !== null && state !== "answered" && state !== "closed"
  if (
    request !== null &&
    ((request.request.tool === item.use.tool && isRequestTool(item.use.tool)) || waits)
  ) {
    return (
      <Marked seq={item.seq}>
        <RequestCard item={request} />
      </Marked>
    )
  }
  const card = request === null ? null : <RequestCard item={request} />
  return task ? (
    <TaskLine item={item} open={open} onToggle={onToggle}>
      {card}
    </TaskLine>
  ) : (
    <ToolCard item={item} ended={ended} open={open} onToggle={onToggle}>
      {card}
    </ToolCard>
  )
}

/** Where `request` stands in `session`, as its own atom tells it. */
const useRequestState = (session: string, request: RequestItem | null): PendingState => {
  const pending = useAtomValue(
    requestStateAtom(requestKey(session, request === null ? "" : request.request.id)),
  )
  return request === null ? NO_REQUEST : pending
}

/** A sentence of Daive, but "nobody answered in time" while a parked card says it. */
const NoticeRow = ({ item }: { readonly item: Extract<Item, { readonly kind: "notice" }> }) => {
  const parked = useAtomValue(parkedRequestAtom(useContext(ConversationSession)))
  const said = parked && "key" in item.text && item.text.key === PARKED_KEY
  return said ? null : <Notice level={item.level} text={item.text} />
}

/** An item that stands alone: a message, a card, a call on its own line, the end of an answer. */
const ItemRow = ({
  item,
  ended,
  open,
  onToggle,
}: {
  readonly item: Item
  readonly ended: boolean
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const facts = useSessionFacts()
  const session = useContext(ConversationSession)
  switch (item.kind) {
    case "user": {
      // A wake-up message is Daive's, drawn as its card; mine that cancelled one says so. A
      // plugin's labelled message is drawn as its line.
      const wake =
        item.command === undefined && item.label === undefined ? parseWakeMessage(item.text) : null
      return (
        <Marked seq={item.seq}>
          {item.letters === undefined ? null : (
            <div className={item.text === "" ? "flex flex-col gap-2" : "mb-3 flex flex-col gap-2"}>
              {item.letters.map((letter, at) =>
                letter.from === "runs" ? (
                  <RunReportLine key={`${letter.from}-${at}`} text={letter.text} />
                ) : (
                  <EventLetterLine key={`${letter.from}-${at}`} text={letter.text} />
                ),
              )}
            </div>
          )}
          {item.label !== undefined ? (
            <PluginMessageLine label={item.label} text={item.text} />
          ) : item.command !== undefined ? (
            <RanCommandCard command={item.command} />
          ) : item.review !== undefined ? (
            <div className="flex flex-col gap-1">
              {wake?.cancelled === true ? <CancelledWakeLine /> : null}
              <ReviewCard
                review={item.review}
                text={wake?.cancelled === true ? wake.rest : item.text}
                session={session}
              />
            </div>
          ) : wake === null ? (
            item.letters !== undefined && item.text === "" ? null : (
              <UserMessage text={item.text} />
            )
          ) : wake.cancelled ? (
            <div className="flex flex-col gap-1">
              <CancelledWakeLine />
              <UserMessage text={wake.rest} />
            </div>
          ) : (
            <WakeCard text={item.text} at={item.at} sleptAt={item.sleptAt} lowered={item.lowered} />
          )}
        </Marked>
      )
    }
    case "prompt":
      return (
        <Marked seq={item.seq}>
          <ActionPrompt text={item.text} run={facts.run} />
        </Marked>
      )
    case "assistant":
    case "thinking":
      // Drawn by `AnswerBlock`, on its own key.
      return null
    case "tool":
      return item.use.tool === SLEEP_CALL ? (
        <Marked seq={item.seq}>
          <SleepCallCard item={item} />
        </Marked>
      ) : (
        <ToolRow item={item} ended={ended} open={open} onToggle={onToggle} />
      )
    case "request":
      return (
        <Marked seq={item.seq}>
          <RequestCard item={item} />
        </Marked>
      )
    case "result":
      return (
        <ResultCard
          verdict={item.verdict}
          data={item.data as Readonly<Record<string, Value>>}
          drawn={facts.outputForm ?? undefined}
        />
      )
    case "notice":
      return <NoticeRow item={item} />
    case "taskEnd":
      return (
        <Marked seq={item.seq}>
          <TaskEndLine event={item.event} />
        </Marked>
      )
    case "end":
      return <AnswerEnd error={item.error} stoppedAt={item.stoppedAt} />
  }
}

/** The line a row folds and unfolds: a call's body, a group's calls; none for the others. */
const lineOf = (row: Row): string | null => {
  switch (row.kind) {
    case "run":
      return row.key
    case "call":
      return `call:${row.item.use.id}`
    case "item":
      return row.item.kind === "tool" ? `call:${row.item.use.id}` : null
    case "answer":
    case "steps":
      return null
  }
}

/**
 * One row of a turn, drawn again only when it changes (`row`), when its call ends (`ended`), or
 * when I fold it: its session's facts and actions come by context, never as properties.
 */
const RowView = memo(function RowView({
  row,
  ended,
  last,
}: {
  readonly row: Row
  readonly ended: boolean
  /** A call of a group: the group's last one, which closes its box. */
  readonly last: boolean
}) {
  const ids = useContext(RowIds)
  const tool = row.kind === "call" || row.kind === "item" ? row.item : null
  const custom = useSlots().toolCards.get(tool?.kind === "tool" ? tool.use.tool : "")
  const density = useContext(TurnDensity)
  const [open, toggle] = useFold(
    lineOf(row),
    row.kind === "run"
      ? row.open
      : custom?.value.open === true ||
          (tool?.kind === "tool" && callOpenIn(density, tool.use.tool)),
  )
  switch (row.kind) {
    case "run":
      return (
        <RunHeader
          row={row}
          ended={ended}
          controls={row.calls.map((call) => `${ids}-call-${call.seq}`).join(" ")}
          onToggle={toggle}
        />
      )
    case "call":
      return (
        <ToolCard
          id={`${ids}-call-${row.item.seq}`}
          item={row.item}
          ended={ended}
          open={open}
          onToggle={toggle}
          grouped={row.run === null ? null : { last }}
        />
      )
    case "item":
      return <ItemRow item={row.item} ended={ended} open={open} onToggle={toggle} />
    case "answer":
    case "steps":
      return null
  }
})

/** The seq of the last thing a turn holds. */
const lastSeqOf = (turn: Turn) => (turn.answer.at(-1) ?? turn.message)?.seq ?? -1

/** The rows of a long turn hidden above a slice: they are drawn on demand, 120 at a time. */
const EarlierRows = ({
  count,
  first,
  onEarlier,
  onStart,
}: {
  readonly count: number
  /** It is above the first slice: the start of the turn can be shown. */
  readonly first: boolean
  readonly onEarlier: (box: HTMLElement | null) => void
  readonly onStart: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const box = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={box}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-default bg-raised px-2 py-1"
    >
      <button
        type="button"
        onClick={() => onEarlier(box.current)}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-small text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChevronUp aria-hidden className="size-3.5" />
        {t("earlierSteps", { count })}
      </button>
      {first ? (
        <button
          type="button"
          onClick={onStart}
          className="ml-auto rounded-md px-1.5 py-1 text-small text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
        >
          {t("showStart")}
        </button>
      ) : null}
    </div>
  )
}

/** Where a line I was reading stood before rows came above it: it is kept there. */
interface Anchor {
  readonly element: Element
  readonly top: number
}

/**
 * A turn in full: my message on the right (or the action's card), then the answer beside
 * Claude's mark, its rows 10 px apart, its receipt's line last. Drawn again only
 * when its turn, where calls may still run (`from`), what is written in it, the search hit or the
 * entry I was sent to in it (`hit`), whether I follow its end (`atBottom`), its receipt or my folds
 * of its groups change; its rows only when they do. A long answer draws `ROWS_SHOWN` rows at a time
 * (`shownRows`): its end, and what I asked for above.
 */
const TurnView = memo(function TurnView({
  turn,
  from,
  writing,
  hit,
  atBottom,
  receipt,
  receiptLast,
  editedBefore,
  onShow,
  density,
}: {
  readonly turn: Turn
  readonly from: number
  readonly writing: WritingPlace | null
  /** The `seq` of the search hit, or of the entry I was sent to, in this turn. */
  readonly hit: number | null
  /** I follow the end of the conversation, and this is its last turn. */
  readonly atBottom: boolean
  /** The line under its answer; `null`: it shows none. */
  readonly receipt: Receipt | null
  /** It is the last turn's: in color. */
  readonly receiptLast: boolean
  /** An edit that counts came by its end. */
  readonly editedBefore: boolean
  /** Brings the call or the message of `seq` into view. */
  readonly onShow: (seq: number) => void
  /** How much the conversation draws; its « steps » draw this turn in `normal`. */
  readonly density: Density
}) {
  const session = useContext(ConversationSession)
  const stepsOpened = useLineOpen(session, stepsFoldKey(turn.key))
  const shownDensity = density === "summary" && stepsOpened ? "normal" : density
  const openLine = useOpenLine()
  const openSteps = useCallback(
    () => openLine(session, stepsFoldKey(turn.key)),
    [openLine, session, turn.key],
  )
  const { toolCards } = useSlots()
  const taskCalls = useContext(TaskCalls)
  // A call that started a task stands alone in every density; so does one a plugin shows open,
  // and Claude's call of `sleep_until`, drawn as its card.
  const standsAlone = useCallback(
    (call: ToolItem) =>
      call.use.tool === SLEEP_CALL ||
      toolCards.get(call.use.tool)?.value.open === true ||
      taskCalls.has(call.use.id),
    [toolCards, taskCalls],
  )
  const runs = useMemo(() => runKeysOf(turn.answer, standsAlone), [turn.answer, standsAlone])
  // What I chose for its groups alone: a fold elsewhere does not draw it again.
  const select = useCallback(
    (folds: ReadonlyMap<string, boolean>) =>
      runs.map((key) => (folds.get(key) === undefined ? "-" : folds.get(key) ? "1" : "0")).join(""),
    [runs],
  )
  const chosen = useAtomValue(foldsAtom(session), select)
  const shown = useRef<ReadonlyArray<Row>>([])
  const rows = useMemo(() => {
    const isOpen = (key: string, byDefault: boolean) => {
      const choice = chosen[runs.indexOf(key)]
      return choice === "1" ? true : choice === "0" ? false : byDefault
    }
    const next = rowsOf(
      turn,
      { density: shownDensity, standsAlone, isOpen, writing, from, hit },
      shown.current,
    )
    shown.current = next
    return next
  }, [turn, shownDensity, standsAlone, runs, chosen, writing, from, hit])
  const [first] = rows
  const message = turn.message !== null && first !== undefined ? first : null
  const answer = useMemo(() => (message === null ? rows : rows.slice(1)), [rows, message])
  // The slices of a long answer drawn; what I ask for is kept in them.
  const slices = useRef<ReadonlyArray<Shown>>([])
  const [asked, ask] = useState(0)
  const drawn = useMemo(() => {
    const next = shownRows(answer, { atBottom, before: slices.current, wanted: hit })
    // Folded short by another density, it is drawn whole; its slices wait for it to be long again.
    if (answer.length > ROWS_SHOWN || slices.current.length === 0) slices.current = next
    return next
  }, [answer, atBottom, asked, hit])
  const parts = useMemo(() => shownParts(answer, drawn), [answer, drawn])
  const anchor = useRef<Anchor | null>(null)
  useLayoutEffect(() => {
    const kept = anchor.current
    if (kept === null) return
    anchor.current = null
    const box = kept.element.closest<HTMLElement>("[data-conversation-scroll]")
    if (box === null) return
    markMoved(box)
    box.scrollTop += kept.element.getBoundingClientRect().top - kept.top
  })
  const onEarlier = (index: number) => (box: HTMLElement | null) => {
    const next = box?.nextElementSibling ?? null
    anchor.current = next === null ? null : { element: next, top: next.getBoundingClientRect().top }
    slices.current = showEarlier(answer, slices.current, index)
    ask((count) => count + 1)
  }
  const turnBox = useRef<HTMLDivElement>(null)
  const onStart = () => {
    slices.current = showStart(answer, slices.current)
    ask((count) => count + 1)
    requestAnimationFrame(() => {
      const element = turnBox.current
      if (element === null) return
      markMoved(element.closest<HTMLElement>("[data-conversation-scroll]"))
      element.scrollIntoView({ block: "start" })
    })
  }
  // Where each row stands among the `seq`s: what its margin draws beside it.
  const lastSeq = lastSeqOf(turn)
  const spans = useMemo(
    () => spansOf(answer, message === null ? (turn.answer[0]?.seq ?? 0) - 1 : seqOfRow(message)),
    [answer, message, turn],
  )
  const index = useMemo(() => new Map(answer.map((row, at) => [row.key, at])), [answer])
  /** The span of the `count` rows hidden right above `row`. */
  const hiddenSpan = (row: Row | undefined, count: number): Span => {
    const at = row === undefined ? answer.length : (index.get(row.key) ?? 0)
    const above = answer[at - count]
    const below = answer[at - 1]
    const from = above === undefined ? undefined : spans.get(above.key)
    const to = below === undefined ? undefined : spans.get(below.key)
    return [from?.[0] ?? lastSeq + 0.5, to?.[1] ?? to?.[0] ?? lastSeq + 0.5]
  }
  // The rows of the turns above the last one are skipped while out of sight, margin included.
  const lazy = !receiptLast
  const after = Math.floor(lastSeq) + 0.5
  return (
    <TurnDensity value={shownDensity}>
      <div ref={turnBox} data-turn={turn.key} className="flex scroll-mt-2 flex-col">
        {message === null ? null : (
          <GutterRow
            first={seqOfRow(message)}
            last={seqOfRow(message)}
            head
            lazy={lazy}
            className="pb-4"
          >
            <RowView key={message.key} row={message} ended last={false} />
          </GutterRow>
        )}
        {/* One list of siblings, keyed: a row keeps its node when the slices around it move. */}
        {parts.flatMap((part, at) => [
          ...(part.hidden === 0
            ? []
            : [
                <GutterRow
                  key={`earlier-${part.rows[0]?.key ?? at}`}
                  first={hiddenSpan(part.rows[0], part.hidden)[0]}
                  last={hiddenSpan(part.rows[0], part.hidden)[1]}
                  lazy={lazy}
                >
                  <EarlierRows
                    count={part.hidden}
                    first={at === 0}
                    onEarlier={onEarlier(part.slice)}
                    onStart={onStart}
                  />
                </GutterRow>,
              ]),
          ...part.rows.map((row, place) => {
            const [first, last] = spans.get(row.key) ?? [after, after]
            return (
              <GutterRow key={row.key} first={first} last={last} lazy={lazy}>
                {row.kind === "answer" ? (
                  <AnswerBlock
                    turn={turn.key}
                    rank={row.rank}
                    landed={row.landed}
                    writing={row.writing}
                  />
                ) : row.kind === "steps" ? (
                  <StepsLine
                    count={row.count}
                    seqs={row.items.map((item) => item.seq).join(" ")}
                    onOpen={openSteps}
                  />
                ) : (
                  <RowView
                    row={row}
                    ended={seqOfRow(row) < from}
                    last={row.kind === "call" && endsRun(row, part.rows[place + 1])}
                  />
                )}
              </GutterRow>
            )
          }),
        ])}
        {receipt === null ? null : (
          <GutterRow first={after} last={after} lazy={lazy}>
            <ReceiptLine
              receipt={receipt}
              foldKey={receiptFoldKey(turn.key)}
              last={receiptLast}
              editedBefore={editedBefore}
              lastText={lastTextOf(turn)}
              onShow={onShow}
            />
          </GutterRow>
        )}
        {/* The space between two turns, the margin through it. */}
        <GutterRow first={after} last={after} className="h-1.5" />
      </div>
    </TurnDensity>
  )
})

/** The `seq`s a row holds, first and last; `null` last for the row being written. */
type Span = readonly [number, number | null]

/**
 * Where each row of an answer stands among the `seq`s, `before` the last one above it: a row that
 * holds none (an open group's header, a block being written) stands between its neighbours, and
 * the block being written last stands open to what comes.
 */
const spansOf = (rows: ReadonlyArray<Row>, before: number): ReadonlyMap<string, Span> => {
  const spans = new Map<string, Span>()
  let previous = before
  for (const [at, row] of rows.entries()) {
    const between = Math.floor(previous) + 0.5
    let span: Span
    switch (row.kind) {
      case "item":
      case "call":
        span = [row.item.seq, row.item.seq]
        break
      case "run": {
        const first = row.calls[0]?.seq ?? between
        span = row.open ? [first - 0.5, first - 0.5] : [first, row.calls.at(-1)?.seq ?? first]
        break
      }
      case "answer":
        span =
          row.landed !== null
            ? [row.landed.seq, row.landed.seq]
            : at === rows.length - 1
              ? [between, null]
              : [between, between]
        break
      case "steps":
        span = [row.items[0]?.seq ?? between, row.items.at(-1)?.seq ?? between]
    }
    spans.set(row.key, span)
    previous = span[1] ?? span[0]
  }
  return spans
}

/** Whether the call `row` is its group's last, `next` the row after it. */
const endsRun = (row: Extract<Row, { readonly kind: "call" }>, next: Row | undefined) =>
  row.run !== null && (next?.kind !== "call" || next.run !== row.run)

/** A folded old turn: its summary line; a click draws it in place. */
const FoldedTurn = memo(function FoldedTurn({ turn }: { readonly turn: Turn }) {
  const t = useT(SessionsWebMessages)
  const actions = useSessionActions()
  const first = (turn.message ?? turn.answer[0])?.seq ?? 0
  return (
    <div data-turn={turn.key} className="scroll-mt-2">
      <GutterRow first={first} last={lastSeqOf(turn)} head lazy className="pb-1">
        <TurnSummary turn={turn} title={t("turnOpen")} onClick={() => actions.openTurn(turn.key)} />
      </GutterRow>
    </div>
  )
})

/** A turn in one line: number, status, my message's first line, edits, cost, a chevron. */
export const TurnSummary = ({
  turn,
  title,
  onClick,
  current = false,
}: {
  readonly turn: Turn
  readonly title: string
  readonly onClick: () => void
  readonly current?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const r = useT(ReviewsWebMessages)
  const f = useFormatters()
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      data-current={current ? "" : undefined}
      className="group flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-small text-secondary transition-colors hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-focus data-current:bg-selected"
    >
      <span className="w-7 shrink-0 text-right text-tertiary tabular-nums">{turn.number}</span>
      <TurnStatusIcon status={turn.status} />
      <span
        className={`min-w-0 flex-1 truncate ${turn.firstLine === null || turn.firstLine === "" ? "text-tertiary italic" : "text-primary"}`}
      >
        {turn.firstLine === null
          ? t("turnFirst")
          : turn.message?.kind === "prompt"
            ? t("turnFromAction")
            : turn.message?.review !== undefined
              ? r("roundShort", {
                  round: turn.message.review.round,
                  notes: turn.message.review.notes,
                })
              : turn.firstLine === ""
                ? t("turnNoText")
                : turn.firstLine}
      </span>
      {turn.edits === 0 ? null : (
        <span className="shrink-0 text-tertiary tabular-nums">
          {t("turnEdits", { count: turn.edits })}
        </span>
      )}
      {turn.cost === null || turn.cost === 0 ? null : (
        <span className="shrink-0 text-tertiary tabular-nums">{f.usd(turn.cost)}</span>
      )}
      <ChevronRight
        aria-hidden
        className="size-3.5 shrink-0 text-disabled opacity-0 transition-opacity group-hover:opacity-100"
      />
    </button>
  )
}

/**
 * "Still writing below", and how many blocks Claude finished since my hand held the page: the
 * finished parts of the text being written (`splitStable`) and each block that landed.
 */
const StillWriting = ({ session }: { readonly session: string }) => {
  const t = useT(SessionsWebMessages)
  const written = useSeenAtomValue(writingAtom(session))
  const [count, setCount] = useState(0)
  const last = useRef<{ readonly key: string; readonly done: number } | null>(null)
  useEffect(() => {
    const before = last.current
    if (written === null) {
      // What was written landed: its end is finished too.
      if (before !== null) setCount((value) => value + 1)
      last.current = null
      return
    }
    const key = `${written.turn}-${written.rank}`
    const done = splitStable(written.text).done.length
    if (before !== null) {
      const more = before.key === key ? Math.max(0, done - before.done) : 1 + done
      if (more > 0) setCount((value) => value + more)
    }
    last.current = { key, done }
  }, [written])
  return (
    <span>
      {t("stillWriting")}
      {count === 0 ? null : ` · ${t("newParagraphs", { count })}`}
    </span>
  )
}

/**
 * "Claude finished writing.", said once per end of an answer while the page is seen; never for
 * the ends already there when it opened.
 */
const FinishedWriting = ({ items }: { readonly items: ReadonlyArray<Item> }) => {
  const t = useT(SessionsWebMessages)
  const seen = useSeen()
  const lastEnd = useMemo(() => items.findLast((item) => item.kind === "end")?.seq ?? null, [items])
  const known = useRef(lastEnd)
  const [said, setSaid] = useState(0)
  useEffect(() => {
    if (lastEnd === known.current) return
    known.current = lastEnd
    if (lastEnd !== null && seen) setSaid((count) => count + 1)
  }, [lastEnd, seen])
  return (
    <p role="status" className="sr-only">
      {said === 0 ? null : <span key={said}>{t("finishedWriting")}</span>}
    </p>
  )
}

/** Whether `turn` holds the item `seq`. */
const holds = (turn: Turn, seq: number) =>
  turn.message?.seq === seq || turn.answer.some((item) => item.seq === seq)

/**
 * The conversation of a session: its turns, the old ones folded into their line, the block Claude
 * is writing in its place, and "Latest messages" when I scrolled up (where it stands now is the
 * line « Now », under it). Its rows read their session's facts and do its `actions` by context.
 */
export const Conversation = ({
  session,
  items,
  turns,
  full,
  actions,
  empty,
  scroller,
  hit,
  wanted = null,
  receipts = NO_RECEIPTS,
  onOpenThread,
  onOverview,
  threadKeys = false,
  densityOn = "page",
}: {
  readonly session: Session
  readonly items: ReadonlyArray<Item>
  readonly turns: ReadonlyArray<Turn>
  /** Whether each turn is drawn in full. */
  readonly full: ReadonlyArray<boolean>
  /** One object for the page's life (`useStableActions`). */
  readonly actions: SessionActions
  /** What shows before the first message. */
  readonly empty: ReactNode
  readonly scroller: RefObject<HTMLDivElement | null>
  /** The `seq` of the search hit shown. */
  readonly hit: number | null
  /** The `seq` of the entry I was sent to (`?request=`, `?at=`): its slice is drawn. */
  readonly wanted?: number | null
  /** The receipt of each turn, in the same order (`useReceipts`). */
  readonly receipts?: ReadonlyArray<Receipt>
  /** Opens the task of a thread of the margin, clicked or reached with `t`. */
  readonly onOpenThread?: ((thread: Thread, tick: Tick | null) => void) | undefined
  /** Opens every piece of work: a bundle of threads, the narrow margin. */
  readonly onOverview?: (() => void) | undefined
  /** `t` and `Shift+T` go through the threads where I read (the session's page). */
  readonly threadKeys?: boolean
  /** Whose density it draws: the page's, or a tile's and a panel's. */
  readonly densityOn?: DensityPlace
}) => {
  const t = useT(SessionsWebMessages)
  const id = session.id
  const ids = useId()
  const content = useRef<HTMLDivElement>(null)
  const heldIn = useCallback((pressed: () => boolean) => selectionHeld(content, pressed), [])
  const { atBottom, held, toBottom } = useFollow(scroller, content, { held: heldIn })
  // A change of density keeps in place what I read; at the bottom, the end stays in view.
  const density = useAtomValue(densityAtom(densityOn))
  const drawnDensity = useRef(density)
  const reading = useRef<Reading | null>(null)
  if (drawnDensity.current !== density) {
    drawnDensity.current = density
    // Measured before the rows change: what the page shows now.
    reading.current = atBottom && !held ? null : readingIn(scroller.current, content.current)
  }
  useLayoutEffect(() => {
    const kept = reading.current
    reading.current = null
    if (kept !== null) keepReading(scroller.current, content.current, kept)
  }, [density, scroller])
  const facts = useAtomValue(sessionFactsAtom(id))
  const writing = useSeenAtomValue(writingPlaceAtom(id))
  const underWay = session.status === "running" || session.status === "waiting"
  const from = liveFrom(items, underWay)
  const edited = useMemo(() => editedSoFar(receipts), [receipts])
  /** Brings the call or the message of `seq` into view, as a search hit. */
  const onShow = useCallback(
    (seq: number) => {
      const box = scroller.current
      const target =
        box?.querySelector(`[data-seq="${seq}"]`) ?? box?.querySelector(`[data-seqs~="${seq}"]`)
      if (box === null || target === null || target === undefined) return
      markMoved(box)
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" })
    },
    [scroller],
  )
  const waiting = session.pending.length > 0
  const taskCalls = useAtomValue(taskCallsAtom(id))
  // The search hit, else the entry I was sent to: the turn that holds it draws its slice.
  const place = hit ?? wanted
  const hitTurn = useMemo(
    () => (place === null ? null : (turns.find((turn) => holds(turn, place))?.key ?? null)),
    [turns, place],
  )
  // What I send lands at the end: the view goes there and follows again.
  const mine = items.findLast((item) => item.kind === "user")?.seq ?? null
  const seen = useRef(mine)
  useEffect(() => {
    if (mine !== seen.current) {
      seen.current = mine
      toBottom(false)
    }
  })
  // So does a command I start (from a block far above, its output shows at the end).
  const liveRun = useAtomValue(sessionCommandRunAtom(id))
  const started = useRef(liveRun)
  useEffect(() => {
    if (liveRun !== null && liveRun !== started.current) toBottom(false)
    started.current = liveRun
  })
  const drawn = new Set(turns.map((turn) => turn.key))
  // A block written before any turn holds it (nothing was said yet): alone, at the end.
  const alone = writing !== null && !drawn.has(writing.turn) ? writing : null
  const last = turns.length - 1
  const after = Math.floor(items.at(-1)?.seq ?? 0) + 0.5
  const scope = useId()
  return (
    <ConversationSession value={id}>
      <SessionFactsContext value={facts ?? NO_FACTS_OF(session)}>
        <SessionActionsContext value={actions}>
          <RowIds value={ids}>
            <TaskCalls value={taskCalls}>
              <ShownHit value={hit}>
                <div className="relative min-h-0 flex-1">
                  <div
                    ref={scroller}
                    data-conversation-scroll=""
                    tabIndex={-1}
                    className="@container h-full overflow-y-auto overscroll-contain px-4 pt-4 outline-hidden [scrollbar-gutter:stable]"
                  >
                    <div
                      ref={content}
                      role="log"
                      aria-label={t("tabConversation")}
                      aria-live="off"
                      data-threads={scope}
                      className="mx-auto flex max-w-3xl flex-col"
                    >
                      {items.length === 0 ? empty : null}
                      {turns.map((turn, index) =>
                        full[index] === true ? (
                          <TurnView
                            key={turn.key}
                            turn={turn}
                            from={lastSeqOf(turn) >= from ? from : Number.POSITIVE_INFINITY}
                            writing={writing !== null && writing.turn === turn.key ? writing : null}
                            hit={hitTurn === turn.key ? place : null}
                            atBottom={index === last && atBottom && !held}
                            receipt={
                              showsReceipt(receipts[index], index, turns.length, underWay)
                                ? receipts[index]
                                : null
                            }
                            receiptLast={index === last}
                            editedBefore={edited[index] === true}
                            onShow={onShow}
                            density={density}
                          />
                        ) : (
                          <FoldedTurn key={turn.key} turn={turn} />
                        ),
                      )}
                      {alone === null ? null : (
                        <GutterRow first={after} last={null}>
                          <AnswerBlock
                            key={`answer-${alone.turn}-${alone.rank}`}
                            turn={alone.turn}
                            rank={alone.rank}
                            landed={null}
                            writing={alone}
                          />
                        </GutterRow>
                      )}
                      <GutterRow first={after} last={after} className="">
                        <LiveCommand />
                      </GutterRow>
                      {/* The threads that live go down to the line « Now ». */}
                      {items.length === 0 ? null : (
                        <GutterRow first={after} last={null} tail className="h-4" />
                      )}
                    </div>
                  </div>
                  <ThreadPointer
                    session={id}
                    scope={scope}
                    content={content}
                    onOpen={onOpenThread}
                    onOverview={onOverview}
                  />
                  {threadKeys ? (
                    <ThreadKeys session={id} scroller={scroller} onOpen={onOpenThread} />
                  ) : null}
                  {atBottom && !(held && underWay) ? null : (
                    <button
                      type="button"
                      onClick={() => toBottom()}
                      className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-tooltip/90 px-3 py-1.5 text-small font-medium text-tooltip-fg shadow-lg backdrop-blur focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <ArrowDown aria-hidden className="size-3.5" />
                      {held && underWay ? (
                        <StillWriting session={id} />
                      ) : waiting ? (
                        t("latestWaiting")
                      ) : (
                        t("latest")
                      )}
                    </button>
                  )}
                  <FinishedWriting items={items} />
                </div>
              </ShownHit>
            </TaskCalls>
          </RowIds>
        </SessionActionsContext>
      </SessionFactsContext>
    </ConversationSession>
  )
}

/** The facts of `session` before its atom is read. */
const NO_FACTS_OF = (session: Session) => ({
  id: session.id,
  cwd: session.cwd,
  run: session.run,
  outputForm: session.outputForm ?? null,
})
