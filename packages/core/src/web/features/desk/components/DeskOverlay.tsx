import { type AttentionItem, becauseOf } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Dialog, EmptyState, KeyCombo, ListSkeleton, useNow } from "@daive/sdk/ui"
import { attentionAtom, heldSessionsAtom, navigate, usePath } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowRight, Inbox } from "lucide-react"
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { answerSentWithin, answerSettling } from "../../sessions/index.ts"
import {
  deskItemsAtom,
  deskOverlayAtom,
  doneAttentionAtom,
  snoozeAttentionAtom,
  useRecordCleared,
} from "../data/desk.ts"
import { DeskWebMessages } from "../messages.ts"
import { afterAnswer, opensAlone } from "../model/afterAnswer.ts"
import { type DeskPress, deskKeyAction } from "../model/deskKeys.ts"
import { deskKindOf } from "../model/deskKind.ts"
import { DeskCard } from "./DeskCard.tsx"
import { TIER_LOOKS } from "./DeskRow.tsx"
import { giveFocusBack, type KeptFocus, keepFocus } from "./keepFocus.ts"

/** How long the thing shown that no longer waits stays, greyed, before the first one comes. */
const GONE_MS = 4_000

/** Whether a key typed in `target` is text being written. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest("[role=combobox], [role=textbox]") !== null)

const pressOf = (event: {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly repeat: boolean
  readonly target: EventTarget | null
}): DeskPress => ({
  key: event.key,
  mod: event.metaKey || event.ctrlKey,
  alt: event.altKey,
  shift: event.shiftKey,
  repeat: event.repeat,
  settling: answerSettling(),
  onRow: false,
  typing: isTyping(event.target),
})

/** Where it is, and when it stops or since when, as the line of the desk says it. */
const Heading = ({ item, gone }: { readonly item: AttentionItem; readonly gone: boolean }) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const now = useNow()
  const look = TIER_LOOKS[item.tier]
  const Icon = look.icon
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="flex min-w-0 items-center gap-2 text-body font-medium text-primary">
        <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
        <span className="truncate">{text(item.title)}</span>
        {item.context === null ? null : (
          <span className="truncate font-normal text-secondary">· {text(item.context)}</span>
        )}
      </span>
      <span className="ml-auto text-small text-tertiary tabular-nums">
        {gone
          ? t("noLongerWaits")
          : item.expiresAt === null
            ? t("since", { at: item.since })
            : t("stops", { at: item.expiresAt, now })}
      </span>
    </div>
  )
}

/**
 * The desk over the page, from anywhere (`Mod+.`, `g n`): the first thing that waits for me, why it
 * is there, its card to answer it in place, and what comes next. Nothing navigates: the page under
 * it stays mounted, and once it closes the focus goes back where it was, with its caret or its
 * selection (`keepFocus`); the composer's text lives in its own atom. Mounted once by the shell.
 */
export const DeskOverlay = () => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const [open, setOpen] = useAtom(deskOverlayAtom)
  const view = useAtomValue(attentionAtom)
  const items = useAtomValue(deskItemsAtom)
  const sessions = useAtomValue(heldSessionsAtom)
  const done = useAtomSet(doneAttentionAtom, { mode: "promiseExit" })
  const snooze = useAtomSet(snoozeAttentionAtom, { mode: "promiseExit" })
  const recordCleared = useRecordCleared()
  const path = usePath()

  // Where the focus was on the page, kept before the dialog takes it (its own effects come after).
  const kept = useRef<KeptFocus | null>(null)
  // What I answered here: it leaves the queue at once, before the server says so.
  const answered = useRef(new Set<string>())
  const known = useRef(new Map<string, AttentionItem>())
  for (const item of items) known.current.set(item.id, item)
  const queue = items.filter((item) => !answered.current.has(item.id))
  const ids = queue.map((item) => item.id)

  const [current, setCurrent] = useState<string | null>(null)
  // Its card shows: a permission or a question by itself, the rest once I ask.
  const [shown, setShown] = useState(false)
  const [ghost, setGhost] = useState<string | null>(null)
  // Its menu of snoozes shows.
  const [snoozing, setSnoozing] = useState(false)

  const kindOf = (id: string) =>
    deskKindOf(known.current.get(id), (session, request) =>
      AsyncResult.isSuccess(sessions)
        ? sessions.value
            .find((one) => one.id === session)
            ?.pending.find((one) => one.id === request)
        : undefined,
    )

  /** Shows `id`, its card open when it may open by itself. */
  const show = (id: string | null, cardOpen?: boolean) => {
    setCurrent(id)
    setSnoozing(false)
    setShown(id !== null && (cardOpen ?? opensAlone(kindOf(id))))
  }

  // On opening only: the queue moves on by itself afterwards.
  // biome-ignore lint/correctness/useExhaustiveDependencies: what it reads is read as it opens.
  useLayoutEffect(() => {
    if (!open) return
    kept.current = keepFocus()
    answered.current = new Set()
    setGhost(null)
    show(ids[0] ?? null)
  }, [open])

  // A page opened from it: the overlay goes, the focus stays on that page.
  const shownPath = useRef(path)
  useEffect(() => {
    if (shownPath.current === path) return
    shownPath.current = path
    kept.current = null
    setOpen(false)
  }, [path, setOpen])

  // The thing shown no longer waits: answered here, the queue moved on already; settled elsewhere,
  // it says so for a moment, greyed, then the first one comes.
  const missing = current !== null && !ids.includes(current) ? current : null
  const latestIds = useRef(ids)
  latestIds.current = ids
  useEffect(() => {
    if (missing === null) return
    if (!answerSentWithin(GONE_MS)) setGhost(missing)
    const timer = setTimeout(() => {
      setGhost(null)
      setCurrent((now) => (now === missing ? (latestIds.current[0] ?? null) : now))
    }, GONE_MS)
    return () => clearTimeout(timer)
  }, [missing])

  const at = current === null ? (ids[0] ?? null) : current
  const item = at === null ? undefined : known.current.get(at)
  const gone = item !== undefined && item.id === ghost
  const index = item === undefined ? -1 : ids.indexOf(item.id)
  const nextId = index === -1 ? ids[0] : ids[index + 1]
  const next = nextId === undefined || nextId === item?.id ? undefined : known.current.get(nextId)

  // A thing whose card stays closed: the focus on "Open it", so that Enter opens it.
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open || shown || item === undefined) return
    const frame = requestAnimationFrame(() =>
      body.current?.querySelector<HTMLElement>("[data-open-it] button")?.focus(),
    )
    return () => cancelAnimationFrame(frame)
  }, [open, shown, item?.id])

  /** It left the queue: the next one is shown. */
  const advance = (id: string) => {
    const after = afterAnswer(ids, id, kindOf)
    answered.current.add(id)
    show(after.next, after.open)
  }
  const onAnswered = (id: string) => {
    const settled = known.current.get(id)
    if (settled !== undefined) recordCleared(settled, "answer")
    advance(id)
  }
  const onDone = (id: string) => {
    void done({ payload: { ids: [id] } }).then((exit) => {
      if (exit._tag !== "Success") return
      const settled = known.current.get(id)
      if (settled !== undefined) recordCleared(settled, "done")
      advance(id)
    })
  }
  const onSnooze = (id: string, until: number) => {
    void snooze({ payload: { id, until } }).then((exit) => {
      if (exit._tag === "Success") advance(id)
    })
  }
  const close = () => setOpen(false)
  const openPage = (target: AttentionItem) => {
    kept.current = null
    close()
    navigate(target.href)
  }

  const move = (by: 1 | -1) => {
    if (ids.length === 0) return
    const from = index === -1 ? 0 : index + by
    const to = ids[Math.min(Math.max(from, 0), ids.length - 1)] ?? null
    if (to !== item?.id) show(to)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return
    const action = deskKeyAction(pressOf(event))
    if (action === "next" || action === "previous") move(action === "next" ? 1 : -1)
    else if (action === "openPage" && item !== undefined) openPage(item)
    else if (action === "done" && item !== undefined && item.done !== null) onDone(item.id)
    else if (action === "snooze" && item !== undefined && !gone) {
      setShown(true)
      setSnoozing((on) => !on)
    } else return
    event.preventDefault()
  }

  /** Esc in a field goes back to its card; elsewhere it closes the overlay, back to my page. */
  const onEscape = (event: globalThis.KeyboardEvent): boolean => {
    // In the menu of snoozes: back to the card, the overlay stays.
    if (event.target instanceof Element && event.target.closest("[data-snooze-menu]") !== null) {
      setSnoozing(false)
      return true
    }
    if (deskKeyAction(pressOf(event)) !== "toCard") return false
    const card = (event.target instanceof Element ? event.target : null)?.closest(
      "[data-desk-card]",
    )
    card?.querySelector<HTMLElement>("[tabindex='-1']")?.focus()
    return card !== null && card !== undefined
  }

  const loading = AsyncResult.isInitial(view)
  const failed = AsyncResult.isFailure(view)
  const title =
    item === undefined || index === -1
      ? t("overlayLabel")
      : t("overlayCount", { at: index + 1, of: ids.length })

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      size="lg"
      returnFocus={() => giveFocusBack(kept.current)}
      onEscape={onEscape}
      footerStatus={
        next === undefined ? undefined : (
          <Button variant="ghost" size="sm" icon={ArrowRight} onClick={() => show(next.id)}>
            {t("next", { title: text(next.title) })}
          </Button>
        )
      }
      footer={
        <span className="inline-flex items-center gap-1 text-small text-tertiary">
          <KeyCombo keys="Escape" />
          {t("backToMyPage")}
        </span>
      }
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys of the desk, over the card's own. */}
      <div ref={body} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
        {loading ? (
          <ListSkeleton rows={2} />
        ) : failed ? (
          <p role="alert" className="text-small text-danger">
            {t("readFailed")}
          </p>
        ) : item === undefined ? (
          <EmptyState
            icon={Inbox}
            title={t("overlayEmpty")}
            description={t("overlayEmptyDescription")}
          />
        ) : (
          <>
            <Heading item={item} gone={gone} />
            {gone ? null : (
              <p className="text-small text-secondary">
                {index === 0
                  ? t("first", { because: text(becauseOf(item)) })
                  : t("here", { because: text(becauseOf(item)) })}
              </p>
            )}
            {gone ? null : shown ? (
              <DeskCard
                key={item.id}
                item={item}
                onAnswered={onAnswered}
                onDone={onDone}
                snoozing={snoozing}
                onSnoozing={setSnoozing}
                onSnooze={onSnooze}
                onOpenPage={openPage}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-small text-secondary">{text(item.why)}</span>
                <span data-open-it="">
                  <Button variant="secondary" size="sm" onClick={() => setShown(true)}>
                    {t("openIt")}
                  </Button>
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
