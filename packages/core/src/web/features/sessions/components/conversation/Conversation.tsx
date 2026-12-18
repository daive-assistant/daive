import {
  isPaused,
  type PermissionDecision,
  type Session,
  type SessionDraft,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { useSlots } from "@daive/sdk/web"
import { ArrowDown, ChevronRight, LoaderCircle } from "lucide-react"
import {
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type Block,
  blocksOf,
  type Item,
  isRequestTool,
  liveFrom,
  runningCallOf,
  shownDraft,
} from "../../model/conversationModel.ts"
import { requestStateOf, saidByACard } from "../../model/requests.ts"
import { lookOf } from "../../model/toolLooks.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { LiveCommand, RanCommandCard, runBlockAction, useSessionCommands } from "./Commands.tsx"
import { ShownHit } from "./folds.tsx"
import {
  ActionPrompt,
  AssistantMessage,
  ClaudeMark,
  Draft,
  EndLine,
  Notice,
  ResultCard,
  Thinking,
  UserMessage,
} from "./Messages.tsx"
import { RequestCard } from "./RequestCard.tsx"
import { ToolCard, ToolGroup } from "./ToolCard.tsx"
import { TurnStatusIcon } from "./TurnLine.tsx"

/** Answers the request `requestId`; gives back why it failed, if it did. */
export type AnswerRequest = (
  requestId: string,
  decision: PermissionDecision,
) => Promise<Text | null>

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

/** "Claude is working", and on what when a tool runs (the violet working line). */
const Working = ({
  items,
  session,
}: {
  readonly items: ReadonlyArray<Item>
  readonly session: Session
}) => {
  const t = useT(SessionsWebMessages)
  const running = runningCallOf(items, true)
  const look =
    running === null ? null : lookOf(running.use.tool, running.use.input, null, session.cwd)
  return (
    <p role="status" className="flex items-center gap-1.5 text-small text-secondary">
      <LoaderCircle
        aria-hidden
        className="size-3.5 shrink-0 animate-spin text-working-dot motion-reduce:animate-none"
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

const BlockView = ({
  block,
  session,
  from,
  onAnswer,
  onPlanApproved,
}: {
  readonly block: Block
  readonly session: Session
  readonly from: number
  readonly onAnswer: AnswerRequest
  readonly onPlanApproved: () => void
}) => {
  if (block.kind === "group") {
    return (
      <ToolGroup
        groupKey={block.key}
        tools={block.tools}
        failed={block.failed}
        running={block.running}
        session={session}
        ended={(block.tools[0]?.seq ?? 0) < from}
      />
    )
  }
  const { item } = block
  const answer = (requestId: string) => (decision: PermissionDecision) =>
    onAnswer(requestId, decision)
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
          <ActionPrompt text={item.text} run={session.run} />
        </Marked>
      )
    case "assistant":
      return (
        <Marked seq={item.seq}>
          <AssistantMessage text={item.text} codeAction={runBlockAction} />
        </Marked>
      )
    case "thinking":
      return (
        <Marked seq={item.seq}>
          <Thinking text={item.text} foldKey={`thinking:${item.seq}`} />
        </Marked>
      )
    case "tool": {
      const request = item.request
      // A question or a plan is its card: the call line would say it twice. So is a call that
      // waits for my yes: its card shows the call; once answered, the line and its answer stay.
      const waits =
        request !== null &&
        requestStateOf(request, session) !== "answered" &&
        requestStateOf(request, session) !== "closed"
      if (
        request !== null &&
        ((request.request.tool === item.use.tool && isRequestTool(item.use.tool)) || waits)
      ) {
        return (
          <Marked seq={item.seq}>
            <RequestCard
              item={request}
              session={session}
              onAnswer={answer(request.request.id)}
              onPlanApproved={onPlanApproved}
            />
          </Marked>
        )
      }
      return (
        <ToolCard item={item} session={session} ended={item.seq < from}>
          {request === null ? null : (
            <RequestCard
              item={request}
              session={session}
              onAnswer={answer(request.request.id)}
              onPlanApproved={onPlanApproved}
            />
          )}
        </ToolCard>
      )
    }
    case "request":
      return (
        <Marked seq={item.seq}>
          <RequestCard
            item={item}
            session={session}
            onAnswer={answer(item.request.id)}
            onPlanApproved={onPlanApproved}
          />
        </Marked>
      )
    case "result":
      return (
        <ResultCard
          verdict={item.verdict}
          data={item.data as Readonly<Record<string, Value>>}
          drawn={session.outputForm}
        />
      )
    case "notice":
      return saidByACard(item.text, session) ? null : <Notice level={item.level} text={item.text} />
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

/**
 * A turn in full: my message on the right (or the action's card), then the answer beside
 * Claude's mark, its parts 10 px apart; `tail` (the draft, the working line) ends the last one.
 */
const TurnView = ({
  turn,
  session,
  from,
  tail,
  onAnswer,
  onPlanApproved,
}: {
  readonly turn: Turn
  readonly session: Session
  readonly from: number
  readonly tail: ReactNode
  readonly onAnswer: AnswerRequest
  readonly onPlanApproved: () => void
}) => {
  const { toolCards } = useSlots()
  const blocks = useMemo(
    () => blocksOf(turn.answer, (tool) => toolCards.get(tool)?.value.open === true),
    [turn.answer, toolCards],
  )
  const message = turn.message
  return (
    <div data-turn={turn.key} className="flex scroll-mt-2 flex-col gap-4">
      {message === null ? null : (
        <BlockView
          block={{ kind: "item", key: `${message.seq}`, item: message }}
          session={session}
          from={from}
          onAnswer={onAnswer}
          onPlanApproved={onPlanApproved}
        />
      )}
      {blocks.length === 0 && tail === null ? null : (
        <div className="flex gap-3">
          <ClaudeMark />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            {blocks.map((block) => (
              <BlockView
                key={block.key}
                block={block}
                session={session}
                from={from}
                onAnswer={onAnswer}
                onPlanApproved={onPlanApproved}
              />
            ))}
            {tail}
          </div>
        </div>
      )}
    </div>
  )
}

/** A folded old turn: its summary line; a click draws it in place. */
const FoldedTurn = ({ turn, onOpen }: { readonly turn: Turn; readonly onOpen: () => void }) => {
  const t = useT(SessionsWebMessages)
  return (
    <div data-turn={turn.key} className="scroll-mt-2">
      <TurnSummary turn={turn} title={t("turnOpen")} onClick={onOpen} />
    </div>
  )
}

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

/**
 * The conversation of a session: its turns, the old ones folded into their line,
 * the block Claude is writing and the one working line in the last answer, and "Latest
 * messages" when I scrolled up.
 */
export const Conversation = ({
  session,
  items,
  turns,
  full,
  draft,
  onAnswer,
  onPlanApproved,
  onOpenTurn,
  empty,
  scroller,
  hit,
}: {
  readonly session: Session
  readonly items: ReadonlyArray<Item>
  readonly turns: ReadonlyArray<Turn>
  /** Whether each turn is drawn in full. */
  readonly full: ReadonlyArray<boolean>
  readonly draft: SessionDraft | null
  readonly onAnswer: AnswerRequest
  readonly onPlanApproved: () => void
  readonly onOpenTurn: (key: string) => void
  /** What shows before the first message. */
  readonly empty: ReactNode
  readonly scroller: RefObject<HTMLDivElement | null>
  /** The `seq` of the search hit shown. */
  readonly hit: number | null
}) => {
  const t = useT(SessionsWebMessages)
  const content = useRef<HTMLDivElement>(null)
  const { atBottom, toBottom } = useFollow(scroller, content)
  const underWay = session.status === "running" || session.status === "waiting"
  const from = liveFrom(items, underWay)
  const shown = shownDraft(draft, items)
  const waiting = session.pending.length > 0
  // A turn that waits for Claude's usage limit does not work: its banner says so.
  const working = session.status === "running" && !isPaused(session) && shown === null && !waiting
  const tail =
    shown === null && !working ? null : (
      <>
        {shown === null ? null : <Draft draft={shown} />}
        {working ? <Working items={items} session={session} /> : null}
      </>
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
  const liveRun = useSessionCommands()?.live?.run ?? null
  const started = useRef(liveRun)
  useEffect(() => {
    if (liveRun !== null && liveRun !== started.current) toBottom(false)
    started.current = liveRun
  })
  return (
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
            {items.length === 0 ? (
              <>
                {empty}
                {tail === null ? null : (
                  <div className="flex gap-3">
                    <ClaudeMark />
                    <div className="flex min-w-0 flex-1 flex-col gap-2.5">{tail}</div>
                  </div>
                )}
              </>
            ) : (
              turns.map((turn, index) =>
                full[index] === true ? (
                  <TurnView
                    key={turn.key}
                    turn={turn}
                    session={session}
                    from={from}
                    tail={index === turns.length - 1 ? tail : null}
                    onAnswer={onAnswer}
                    onPlanApproved={onPlanApproved}
                  />
                ) : (
                  <FoldedTurn key={turn.key} turn={turn} onOpen={() => onOpenTurn(turn.key)} />
                ),
              )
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
  )
}
