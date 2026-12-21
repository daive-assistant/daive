import {
  isPaused,
  type KnownChecks,
  type Receipt,
  receiptsOf,
  type Session,
  type SessionEntry,
} from "@daive/sdk/contracts"
import { useSeenAtomValue } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { receiptChecksAtom } from "../../data/receipts.ts"
import { conversationAtom } from "../../data/sessions.ts"
import { callsOf, type Item, sameValue } from "../../model/conversationModel.ts"
import { turnStartsOf } from "../../model/receiptModel.ts"
import { firstWaiting } from "../../model/requests.ts"
import { planOf } from "../../model/toolLooks.ts"
import {
  fullTurns,
  searchTurns,
  stepHit,
  type Turn,
  turnsOf,
  turnToJump,
} from "../../model/turnsModel.ts"
import { markMoved } from "../conversation/Conversation.tsx"
import { openedTurnsAtom, useOpenLine } from "../conversation/folds.tsx"
import { useCardOutOfView } from "../conversation/RequestCard.tsx"
import { useSearchHighlight } from "../conversation/searchHighlight.ts"
import type { SearchState } from "./TurnsMenu.tsx"

/** Scrolls the box of the conversation to `element`, centered or at its top. */
export const reveal = (element: Element | null, block: ScrollLogicalPosition = "center") => {
  markMoved(element?.closest<HTMLElement>("[data-conversation-scroll]") ?? null)
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  element?.scrollIntoView({ block, behavior: reduce ? "auto" : "smooth" })
}

/**
 * What a reader of a session's conversation needs, on its page, in a tile or in a panel: its
 * entries as items and turns, the turn shown whole, the search and its hit, the request that waits
 * out of view, the plan, and the moves through the turns, all of them on the box `scroller`.
 */
export interface SessionReading {
  /** The box the conversation scrolls in: `SessionBody` gives it to `Conversation`. */
  readonly scroller: RefObject<HTMLDivElement | null>
  /** `undefined` while the conversation is read; see `failed`. */
  readonly entries: ReadonlyArray<SessionEntry> | undefined
  readonly failed: boolean
  readonly items: ReadonlyArray<Item>
  readonly turns: ReadonlyArray<Turn>
  /** The receipt of each turn, in the same order (`useReceipts`). */
  readonly receipts: ReadonlyArray<Receipt>
  readonly full: ReadonlyArray<boolean>
  readonly plan: ReturnType<typeof planOf>
  readonly waiting: ReturnType<typeof firstWaiting>
  readonly waitingAway: boolean
  readonly search: SearchState
  readonly searching: boolean
  readonly hit: number | null
  readonly openTurn: (key: string) => void
  /** Opens the turn `key` and brings it to the top of the box. */
  readonly showTurn: (key: string) => void
  readonly scrollToSeq: (seq: number) => void
  /** Goes to the previous turn (`-1`) or the next (`1`). */
  readonly jump: (direction: 1 | -1) => void
}

const NO_ITEMS: ReadonlyArray<Item> = []

/**
 * The turns of `items`, each turn whose items did not change the very object it was at the last
 * render (`turnsOf(…, before)`): a turn drawn with `memo` is not drawn again.
 */
export const useTurns = (
  items: ReadonlyArray<Item>,
  last: { readonly underWay: boolean; readonly paused: boolean; readonly cut: boolean },
): ReadonlyArray<Turn> => {
  const shown = useRef<ReadonlyArray<Turn>>([])
  const { underWay, paused, cut } = last
  return useMemo(() => {
    const turns = turnsOf(items, { underWay, paused, cut }, shown.current)
    shown.current = turns
    return turns
  }, [items, underWay, paused, cut])
}

const NO_RECEIPTS: ReadonlyArray<Receipt> = []

/**
 * The receipt of each of `turns`, computed in the browser from `entries`, the vocabulary and what
 * the project and I call checks, `known` (`receiptsOf`). A receipt equal to the one drawn before is that very object: a turn whose
 * receipt did not change is not drawn again.
 */
export const useReceipts = (
  session: Session | undefined,
  entries: ReadonlyArray<SessionEntry> | undefined,
  turns: ReadonlyArray<Turn>,
  known: KnownChecks,
): ReadonlyArray<Receipt> => {
  const shown = useRef<ReadonlyArray<Receipt>>(NO_RECEIPTS)
  const folder = session?.cwd ?? ""
  return useMemo(() => {
    if (entries === undefined || turns.length === 0) return NO_RECEIPTS
    const next = receiptsOf(entries, turnStartsOf(turns), { folder, known })
    const before = shown.current
    const kept = next.map((receipt, index) => {
      const old = before[index]
      return old !== undefined && sameValue(old, receipt) ? old : receipt
    })
    const same = kept.length === before.length && kept.every((one, index) => one === before[index])
    shown.current = same ? before : kept
    return shown.current
  }, [entries, turns, folder, known])
}

/**
 * What a reader of a session's conversation needs, from the conversation folded once for every
 * reader (`conversationAtom`): a session opened by an action shows its first message as the
 * action's.
 */
export const useSessionReading = (session: Session, seen = true): SessionReading => {
  const id = session.id
  const scroller = useRef<HTMLDivElement>(null)
  // The entries alone: what Claude is writing is read by its block, never here. Unseen (another
  // tab, off screen, the browser tab behind), the last ones read, without listening.
  const conversation = useSeenAtomValue(conversationAtom(id), { when: seen })
  const folded = AsyncResult.isSuccess(conversation) ? conversation.value : undefined
  const entries = folded?.entries
  const items = folded?.items ?? NO_ITEMS
  const underWay = session.status === "running" || session.status === "waiting"
  const paused = isPaused(session)
  const turns = useTurns(items, { underWay, paused, cut: session.status === "interrupted" })
  const known = useAtomValue(receiptChecksAtom(id))
  const receipts = useReceipts(session, entries, turns, known)
  const plan = useMemo(() => planOf(callsOf(items)), [items])
  const waiting = firstWaiting(session)
  const waitingAway = useCardOutOfView(waiting?.id ?? null, items.length)

  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState<number | null>(null)
  const hits = useMemo(() => searchTurns(turns, query, session.cwd), [turns, query, session.cwd])
  const hit = index === null ? null : (hits[index] ?? null)
  const opened = useAtomValue(openedTurnsAtom(id))
  const openLine = useOpenLine()
  const openTurn = useCallback((key: string) => openLine(id, key), [openLine, id])
  const full = useMemo(() => fullTurns(turns, opened, hit), [turns, opened, hit])

  const scrollToSeq = useCallback(
    (seq: number) => {
      const box = scroller.current
      if (box === null) return
      requestAnimationFrame(() =>
        reveal(
          box.querySelector(`[data-seq="${seq}"]`) ?? box.querySelector(`[data-seqs~="${seq}"]`),
        ),
      )
    },
    [scroller],
  )
  useEffect(() => {
    if (hit !== null) scrollToSeq(hit.seq)
  }, [hit, scrollToSeq])
  // Where the query shows, painted; the hit brighter.
  useSearchHighlight(
    scroller,
    searching ? query : "",
    hit?.seq ?? null,
    items.length + full.filter(Boolean).length,
  )

  const search: SearchState = {
    open: searching,
    query,
    count: hits.length,
    index,
    setQuery: (next) => {
      setQuery(next)
      setIndex(searchTurns(turns, next, session.cwd).length === 0 ? null : 0)
    },
    step: (direction) => setIndex(stepHit(hits.length, index, direction)),
    close: () => {
      setSearching(false)
      setQuery("")
      setIndex(null)
    },
    start: () => setSearching(true),
  }

  const showTurn = useCallback(
    (key: string) => {
      openTurn(key)
      requestAnimationFrame(() =>
        reveal(scroller.current?.querySelector(`[data-turn="${key}"]`) ?? null, "start"),
      )
    },
    [openTurn, scroller],
  )
  const jump = useCallback(
    (direction: 1 | -1) => {
      const box = scroller.current
      if (box === null) return
      const top = box.getBoundingClientRect().top
      const tops = [...box.querySelectorAll("[data-turn]")].map(
        (element) => element.getBoundingClientRect().top - top + box.scrollTop,
      )
      const to = turnToJump(tops, box.scrollTop, direction)
      if (to === null) return
      markMoved(box)
      box.scrollTo({ top: to - 8 })
    },
    [scroller],
  )

  return {
    scroller,
    entries,
    failed: AsyncResult.isFailure(conversation),
    items,
    turns,
    receipts,
    full,
    plan,
    waiting,
    waitingAway,
    search,
    searching,
    hit: hit?.seq ?? null,
    openTurn,
    showTurn,
    scrollToSeq,
    jump,
  }
}
