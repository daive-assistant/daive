import { isPaused, type Receipt, type Session, type Value } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { TONE_DOT_TEXT } from "@daive/sdk/ui"
import { useSeenAtomValue, useSlots, WORK_LOOK } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ArrowDown, ChevronRight } from "lucide-react"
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
import {
  parkedRequestAtom,
  requestKey,
  requestStateAtom,
  sessionCommandRunAtom,
  sessionFactsAtom,
  writingPlaceAtom,
} from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type Item,
  isRequestTool,
  liveFrom,
  type RequestItem,
  runningCallOf,
  type ToolItem,
} from "../../model/conversationModel.ts"
import { editedSoFar, receiptFoldKey, showsReceipt } from "../../model/receiptModel.ts"
import { PARKED_KEY, type PendingState, stateOfItem } from "../../model/requests.ts"
import { type Row, rowsOf, runKeysOf, seqOfRow, type WritingPlace } from "../../model/rowsModel.ts"
import { lookOf } from "../../model/toolLooks.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { AnswerBlock } from "./AnswerBlock.tsx"
import { LiveCommand, RanCommandCard } from "./Commands.tsx"
import { ConversationSession, foldsAtom, ShownHit, useFold } from "./folds.tsx"
import { ActionPrompt, ClaudeMark, EndLine, Notice, ResultCard, UserMessage } from "./Messages.tsx"
import { ReceiptLine } from "./ReceiptLine.tsx"
import { RequestCard } from "./RequestCard.tsx"
import {
  type SessionActions,
  SessionActionsContext,
  SessionFactsContext,
  useSessionActions,
  useSessionFacts,
} from "./SessionActions.tsx"
import { TaskEndLine } from "./TaskEndLine.tsx"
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

/**
 * Follows the bottom of `scroller` as its content grows, as long as I am there: scrolled up,
 * it stays put and says so; `toBottom` goes back and follows again.
 */
export const useFollow = (
  scroller: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
) => {
  const [atBottom, setAtBottom] = useState(true)
  const following = useRef(true)
  useEffect(() => {
    const element = scroller.current
    if (element === null) return
    // Only I leave the bottom: a scroll the browser makes as the content shrinks and grows again
    // (a card folding into its line) must not stop the following.
    let touched = 0
    const touch = () => {
      touched = performance.now()
    }
    // The scrollbar is the box itself; a click on a button inside is no scroll.
    const press = (event: PointerEvent) => {
      if (event.target === element) touch()
    }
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
    return () => {
      element.removeEventListener("scroll", onScroll)
      element.removeEventListener("wheel", touch)
      element.removeEventListener("touchmove", touch)
      element.removeEventListener("pointerdown", press)
      element.removeEventListener("keydown", key)
    }
  }, [scroller])
  useLayoutEffect(() => {
    const element = scroller.current
    const inner = content.current
    if (element === null || inner === null) return
    const observer = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [scroller, content])
  const toBottom = (smooth = true) => {
    const element = scroller.current
    if (element === null) return
    following.current = true
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    element.scrollTo({ top: element.scrollHeight, behavior: reduce || !smooth ? "auto" : "smooth" })
  }
  return { atBottom, toBottom }
}

const WorkingIcon = WORK_LOOK.working.icon

/** "Claude is working", and on what when a tool runs (the working state's line). */
const Working = ({ answer }: { readonly answer: ReadonlyArray<Item> }) => {
  const t = useT(SessionsWebMessages)
  const { cwd } = useSessionFacts()
  const running = runningCallOf(answer, true)
  const look = running === null ? null : lookOf(running.use.tool, running.use.input, null, cwd)
  return (
    <p role="status" className="flex items-center gap-1.5 text-small text-secondary">
      <WorkingIcon
        aria-hidden
        className={`size-3.5 shrink-0 motion-safe:animate-spin ${TONE_DOT_TEXT[WORK_LOOK.working.tone]}`}
      />
      <span className="min-w-0 truncate">
        {look === null
          ? t("working")
          : t("workingOn", { verb: t(look.verb), subject: look.subject })}
      </span>
    </p>
  )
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
  return (
    <ToolCard item={item} ended={ended} open={open} onToggle={onToggle}>
      {request === null ? null : <RequestCard item={request} />}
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
  switch (item.kind) {
    case "user":
      return (
        <Marked seq={item.seq}>
          {item.command === undefined ? (
            <UserMessage text={item.text} />
          ) : (
            <RanCommandCard command={item.command} />
          )}
        </Marked>
      )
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
      return <ToolRow item={item} ended={ended} open={open} onToggle={onToggle} />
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
      return (
        <EndLine
          error={item.error}
          costUsd={item.costUsd}
          durationMs={item.durationMs}
          tools={item.tools}
          stoppedAt={item.stoppedAt}
        />
      )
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
  const [open, toggle] = useFold(
    lineOf(row),
    row.kind === "run" ? row.open : custom?.value.open === true,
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
      return null
  }
})

/** The seq of the last thing a turn holds. */
const lastSeqOf = (turn: Turn) => (turn.answer.at(-1) ?? turn.message)?.seq ?? -1

/**
 * A turn in full: my message on the right (or the action's card), then the answer beside
 * Claude's mark, its rows 10 px apart, its receipt's line, the working line last. Drawn again only
 * when its turn, where calls may still run (`from`), what is written in it, the search hit in it,
 * its receipt or my folds of its groups change; its rows only when they do.
 */
const TurnView = memo(function TurnView({
  turn,
  from,
  writing,
  hit,
  working,
  receipt,
  receiptLast,
  editedBefore,
  onShow,
}: {
  readonly turn: Turn
  readonly from: number
  readonly writing: WritingPlace | null
  readonly hit: number | null
  readonly working: boolean
  /** The line under its answer; `null`: it shows none. */
  readonly receipt: Receipt | null
  /** It is the last turn's: in color. */
  readonly receiptLast: boolean
  /** An edit that counts came by its end. */
  readonly editedBefore: boolean
  /** Brings the call or the message of `seq` into view. */
  readonly onShow: (seq: number) => void
}) {
  const session = useContext(ConversationSession)
  const { toolCards } = useSlots()
  const standsAlone = useCallback(
    (tool: string) => toolCards.get(tool)?.value.open === true,
    [toolCards],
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
    const next = rowsOf(turn, { standsAlone, isOpen, writing, from, hit }, shown.current)
    shown.current = next
    return next
  }, [turn, standsAlone, runs, chosen, writing, from, hit])
  const [first] = rows
  const message = turn.message !== null && first !== undefined ? first : null
  const answer = message === null ? rows : rows.slice(1)
  return (
    <div data-turn={turn.key} className="flex scroll-mt-2 flex-col gap-4">
      {message === null ? null : <RowView key={message.key} row={message} ended last={false} />}
      {answer.length === 0 && !working && receipt === null ? null : (
        <div className="flex gap-3">
          <ClaudeMark />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            {answer.map((row, index) =>
              row.kind === "answer" ? (
                <AnswerBlock
                  key={row.key}
                  turn={turn.key}
                  rank={row.rank}
                  landed={row.landed}
                  writing={row.writing}
                />
              ) : (
                <RowView
                  key={row.key}
                  row={row}
                  ended={seqOfRow(row) < from}
                  last={row.kind === "call" && endsRun(row, answer[index + 1])}
                />
              ),
            )}
            {receipt === null ? null : (
              <ReceiptLine
                receipt={receipt}
                foldKey={receiptFoldKey(turn.key)}
                last={receiptLast}
                editedBefore={editedBefore}
                onShow={onShow}
              />
            )}
            {working ? <Working answer={turn.answer} /> : null}
          </div>
        </div>
      )}
    </div>
  )
})

/** Whether the call `row` is its group's last, `next` the row after it. */
const endsRun = (row: Extract<Row, { readonly kind: "call" }>, next: Row | undefined) =>
  row.run !== null && (next?.kind !== "call" || next.run !== row.run)

/** A folded old turn: its summary line; a click draws it in place. */
const FoldedTurn = memo(function FoldedTurn({ turn }: { readonly turn: Turn }) {
  const t = useT(SessionsWebMessages)
  const actions = useSessionActions()
  return (
    <div data-turn={turn.key} className="scroll-mt-2">
      <TurnSummary turn={turn} title={t("turnOpen")} onClick={() => actions.openTurn(turn.key)} />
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

/** Whether `turn` holds the item `seq`. */
const holds = (turn: Turn, seq: number) =>
  turn.message?.seq === seq || turn.answer.some((item) => item.seq === seq)

/**
 * The conversation of a session: its turns, the old ones folded into their line, the block Claude
 * is writing in its place and the one working line in the last answer, and "Latest messages" when
 * I scrolled up. Its rows read their session's facts and do its `actions` by context.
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
  receipts = NO_RECEIPTS,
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
  /** The receipt of each turn, in the same order (`useReceipts`). */
  readonly receipts?: ReadonlyArray<Receipt>
}) => {
  const t = useT(SessionsWebMessages)
  const id = session.id
  const ids = useId()
  const content = useRef<HTMLDivElement>(null)
  const { atBottom, toBottom } = useFollow(scroller, content)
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
  // A turn that waits for Claude's usage limit does not work: its banner says so.
  const working = session.status === "running" && !isPaused(session) && writing === null && !waiting
  const hitTurn = useMemo(
    () => (hit === null ? null : (turns.find((turn) => holds(turn, hit))?.key ?? null)),
    [turns, hit],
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
  return (
    <ConversationSession value={id}>
      <SessionFactsContext value={facts ?? NO_FACTS_OF(session)}>
        <SessionActionsContext value={actions}>
          <RowIds value={ids}>
            <ShownHit value={hit}>
              <div className="relative min-h-0 flex-1">
                <div
                  ref={scroller}
                  data-conversation-scroll=""
                  tabIndex={-1}
                  className="@container h-full overflow-y-auto overscroll-contain px-4 py-4 outline-hidden [scrollbar-gutter:stable]"
                >
                  <div
                    ref={content}
                    role="log"
                    aria-label={t("tabConversation")}
                    aria-live="off"
                    className="mx-auto flex max-w-3xl flex-col gap-4"
                  >
                    {items.length === 0 ? empty : null}
                    {turns.map((turn, index) =>
                      full[index] === true ? (
                        <TurnView
                          key={turn.key}
                          turn={turn}
                          from={lastSeqOf(turn) >= from ? from : Number.POSITIVE_INFINITY}
                          writing={writing !== null && writing.turn === turn.key ? writing : null}
                          hit={hitTurn === turn.key ? hit : null}
                          working={index === last && working}
                          receipt={
                            showsReceipt(receipts[index], index, turns.length, underWay)
                              ? receipts[index]
                              : null
                          }
                          receiptLast={index === last}
                          editedBefore={edited[index] === true}
                          onShow={onShow}
                        />
                      ) : (
                        <FoldedTurn key={turn.key} turn={turn} />
                      ),
                    )}
                    {alone === null && !(working && turns.length === 0) ? null : (
                      <div className="flex gap-3">
                        <ClaudeMark />
                        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                          {alone === null ? null : (
                            <AnswerBlock
                              key={`answer-${alone.turn}-${alone.rank}`}
                              turn={alone.turn}
                              rank={alone.rank}
                              landed={null}
                              writing={alone}
                            />
                          )}
                          {working && turns.length === 0 ? <Working answer={items} /> : null}
                        </div>
                      </div>
                    )}
                    <LiveCommand />
                  </div>
                </div>
                {atBottom ? null : (
                  <button
                    type="button"
                    onClick={() => toBottom()}
                    className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-tooltip/90 px-3 py-1.5 text-small font-medium text-tooltip-fg shadow-lg backdrop-blur focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <ArrowDown aria-hidden className="size-3.5" />
                    {waiting ? t("latestWaiting") : t("latest")}
                  </button>
                )}
              </div>
            </ShownHit>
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
