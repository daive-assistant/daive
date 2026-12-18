import type { AttentionItem, AttentionTier, AttentionView } from "@daive/sdk/contracts"
import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  GroupLabel,
  KeyCombo,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  TwoStepButton,
} from "@daive/sdk/ui"
import {
  attentionAtom,
  connectionLostAtom,
  failureTextOf,
  heldSessionsAtom,
  hrefOf,
  loadableOf,
  navigate,
  usePageContext,
  useShortcut,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUp, Bot } from "lucide-react"
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { waitingBadgeAtom } from "../../automations/index.ts"
import { answerSentWithin, answerSettling } from "../../sessions/index.ts"
import { DeskRow, TIER_LOOKS } from "../components/DeskRow.tsx"
import { DeskSnoozed, DeskZero } from "../components/DeskZero.tsx"
import {
  deskReturnAtom,
  doneAttentionAtom,
  snoozeAttentionAtom,
  useRecordCleared,
} from "../data/desk.ts"
import { DeskWebMessages } from "../messages.ts"
import { afterAnswer, type DeskKind } from "../model/afterAnswer.ts"
import { shownLinesOf } from "../model/desk.ts"
import { type DeskKeyAction, deskKeyAction } from "../model/deskKeys.ts"
import { deskKindOf } from "../model/deskKind.ts"
import { backToDeskOf } from "../model/deskReturn.ts"
import { settle } from "../model/settle.ts"

/** How long a line open that no longer waits stays, greyed, before it goes. */
const GONE_MS = 4_000

/**
 * The runs of automations that wait for my go-ahead: until the desk shows them itself, a link to
 * the queue, where they wait.
 */
const AutomationsWaiting = () => {
  const t = useT(DeskWebMessages)
  const badge = useAtomValue(waitingBadgeAtom)
  if (badge === null) return null
  return (
    <div>
      <Button variant="secondary" icon={Bot} href={hrefOf("/runs")}>
        {t("automationsWaiting", { count: badge.count })}
      </Button>
    </div>
  )
}

/** Whether a key typed in `target` is text being written. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest("[role=combobox], [role=textbox]") !== null)

/** The id of the line `element` is in, `null` outside every line. */
const lineOf = (element: Element | null): string | null =>
  element?.closest("li")?.querySelector<HTMLElement>("[data-desk-line]")?.dataset.deskLine ?? null

/** The frame `element` scrolls in: its nearest ancestor that scrolls, else `null`. */
const scrollFrameOf = (element: Element | null): HTMLElement | null => {
  for (let at = element?.parentElement ?? null; at !== null; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY
    if (overflow === "auto" || overflow === "scroll") return at
  }
  return null
}

/** The keys of the desk, as its foot shows them. */
const KEYS: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
  [["J", "K"], "keys.move"],
  [["Enter"], "keys.open"],
  [["Mod+Enter"], "keys.answer"],
  [["D"], "keys.done"],
  [["S"], "keys.snooze"],
  [["Shift+Enter"], "keys.page"],
  [["U"], "keys.admit"],
  [["Mod+."], "keys.overlay"],
]

const KeysHint = () => {
  const t = useT(DeskWebMessages)
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-tertiary">
      {KEYS.map(([keys, label]) => (
        <span key={label} className="inline-flex items-center gap-1">
          {keys.map((key) => (
            <KeyCombo key={key} keys={key} />
          ))}
          {t(label as "keys.move")}
        </span>
      ))}
    </p>
  )
}

/** The name and the rule of a place, its count, and what can be done to all its lines at once. */
const TierHeading = ({
  tier,
  id,
  count,
  more,
  onMore,
  doneAll,
}: {
  readonly tier: AttentionTier
  readonly id: string
  readonly count: number
  readonly more: number
  readonly onMore: () => void
  /** "Mark all read" or "Dismiss all": never on an answer nor a go-ahead. */
  readonly doneAll: (() => void) | null
}) => {
  const t = useT(DeskWebMessages)
  return (
    <div className="flex min-w-0 items-center gap-2">
      <GroupLabel
        id={id}
        tone={TIER_LOOKS[tier].tone === "danger" ? "danger" : "waiting"}
        icon={TIER_LOOKS[tier].icon}
        count={count}
        hint={t(`rule.${tier}`)}
      >
        {t(`tier.${tier}`)}
      </GroupLabel>
      <span className="ml-auto flex items-center gap-2">
        {more === 0 ? null : (
          <Button variant="ghost" size="sm" onClick={onMore}>
            {t("showMore", { count: more })}
          </Button>
        )}
        {doneAll === null ? null : (
          <TwoStepButton
            size="sm"
            label={tier === "review" ? t("markAllRead") : t("dismissAll")}
            confirmLabel={tier === "review" ? t("markAllReadConfirm") : t("dismissAllConfirm")}
            onConfirm={doneAll}
          />
        )}
      </span>
    </div>
  )
}

/**
 * Every line, under the name and the rule of its place, answered in place: one line open at a
 * time, the order settled under it (`settle`), the keys of the desk (`deskKeyAction`) on it.
 */
const DeskList = ({ view }: { readonly view: AttentionView }) => {
  const t = useT(DeskWebMessages)
  const sessions = useAtomValue(heldSessionsAtom)
  const lost = useAtomValue(connectionLostAtom)
  const done = useAtomSet(doneAttentionAtom, { mode: "promiseExit" })
  const snooze = useAtomSet(snoozeAttentionAtom, { mode: "promiseExit" })
  const recordCleared = useRecordCleared()
  // Back from the page `Shift+Enter` opened (the pill, the browser's Back): where the desk was.
  const [kept, setKept] = useAtom(deskReturnAtom)
  const [restored] = useState(() =>
    backToDeskOf(kept, "/") === "desk" && kept !== null ? kept : null,
  )
  const ranked = view.items
  const rankedIds = useMemo(() => ranked.map((item) => item.id), [ranked])

  // Every line seen, kept to draw the one open after it no longer waits.
  const known = useRef(new Map<string, AttentionItem>())
  for (const item of ranked) known.current.set(item.id, item)

  const [open, setOpen] = useState<string | null>(() =>
    restored?.open !== null && restored?.open !== undefined && rankedIds.includes(restored.open)
      ? restored.open
      : null,
  )
  const [shown, setShown] = useState<ReadonlyArray<string>>(rankedIds)
  const [expanded, setExpanded] = useState<ReadonlySet<AttentionTier>>(new Set())
  const [error, setError] = useState<ReturnType<typeof failureTextOf>>(null)
  // The line whose menu of snoozes shows: it is the line open.
  const [snoozing, setSnoozing] = useState<string | null>(null)
  useEffect(() => {
    if (snoozing !== null && snoozing !== open) setSnoozing(null)
  }, [snoozing, open])
  const settled = settle(shown, rankedIds, open)
  const sameAsShown =
    settled.order.length === shown.length && settled.order.every((id, at) => shown[at] === id)
  useEffect(() => {
    if (!sameAsShown) setShown(settled.order)
  })

  // The line open no longer waits. Settled elsewhere (another tab, its page, Claude), it says so
  // for a moment, greyed, then goes; settled by my answer here, the desk moves on (`moveOn`), and
  // closes it all the same should nothing move on.
  const missing = open !== null && !rankedIds.includes(open) ? open : null
  const [ghost, setGhost] = useState<string | null>(null)
  useEffect(() => {
    if (missing === null) return
    if (!answerSentWithin(GONE_MS)) setGhost(missing)
    const timer = setTimeout(
      () => setOpen((current) => (current === missing ? null : current)),
      GONE_MS,
    )
    return () => clearTimeout(timer)
  }, [missing])
  const gone = ghost !== null && ghost === missing ? ghost : null

  const order = useMemo(
    () => settled.order.flatMap((id) => known.current.get(id) ?? []),
    [settled.order],
  )
  const { lines, more } = shownLinesOf(order, expanded, open)
  const lineIds = useMemo(() => lines.map((item) => item.id), [lines])
  const firstId = ranked[0]?.id

  // The line the cursor is on: the one the focus is in, else the one open.
  const cursor = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const focusLine = useCallback((id: string | null) => {
    if (id === null) return
    cursor.current = id
    requestAnimationFrame(() => {
      const line = list.current?.querySelector<HTMLElement>(`[data-desk-line="${CSS.escape(id)}"]`)
      line?.closest<HTMLElement>("li")?.focus()
    })
  }, [])
  // Opened, the desk puts the focus on its first line; back from a page, on the line it was on, as
  // far down as it was. A line opened again puts the focus inside its card by itself.
  const focusedOnce = useRef(false)
  useEffect(() => {
    if (focusedOnce.current || lineIds[0] === undefined) return
    focusedOnce.current = true
    if (restored === null) {
      focusLine(lineIds[0])
      return
    }
    setKept(null)
    const at =
      restored.cursor !== null && lineIds.includes(restored.cursor)
        ? restored.cursor
        : (lineIds[0] ?? null)
    cursor.current = at
    requestAnimationFrame(() => {
      const frame = scrollFrameOf(list.current)
      if (open === null && at !== null) {
        list.current
          ?.querySelector<HTMLElement>(`[data-desk-line="${CSS.escape(at)}"]`)
          ?.closest<HTMLElement>("li")
          ?.focus({ preventScroll: true })
      }
      if (frame !== null) frame.scrollTop = restored.scrollTop
    })
  }, [lineIds, focusLine, restored, setKept, open])

  /** Opens the page of `item`, the way back to the desk kept for its pill and the browser's Back. */
  const keepReturn = (item: AttentionItem) =>
    setKept({
      cursor: item.id,
      open,
      scrollTop: scrollFrameOf(list.current)?.scrollTop ?? 0,
      page: item.href,
    })

  /** What a line asks, to know whether it may open by itself after an answer. */
  const kindOf = (id: string): DeskKind =>
    deskKindOf(known.current.get(id), (session, request) =>
      AsyncResult.isSuccess(sessions)
        ? sessions.value
            .find((one) => one.id === session)
            ?.pending.find((one) => one.id === request)
        : undefined,
    )

  /** My answer, or my "done", went through: the cursor goes on, a permission or a question open. */
  const moveOn = (id: string) => {
    const next = afterAnswer(lineIds, id, kindOf)
    setOpen(next.open ? next.next : null)
    if (next.open && next.next !== null) cursor.current = next.next
    else focusLine(next.next)
  }

  /** I answered `id` here: it is cleared, and the desk moves on. */
  const onAnswered = (id: string) => {
    const item = known.current.get(id)
    if (item !== undefined) recordCleared(item, "answer")
    moveOn(id)
  }

  const doneOf = async (ids: ReadonlyArray<string>) => {
    const failure = failureTextOf(await done({ payload: { ids } }))
    setError(failure)
    if (failure === null) {
      for (const id of ids) {
        const item = known.current.get(id)
        if (item !== undefined) recordCleared(item, "done")
      }
    }
    return failure === null
  }
  const onDone = (id: string) => {
    void doneOf([id]).then((ok) => {
      if (ok) moveOn(id)
    })
  }

  /** I chose when `id` comes back: it leaves the list, and the desk moves on. */
  const onSnooze = (id: string, until: number) => {
    void snooze({ payload: { id, until } }).then((exit) => {
      const failure = failureTextOf(exit)
      setError(failure)
      if (failure !== null) return
      setSnoozing(null)
      moveOn(id)
    })
  }

  const act = (action: DeskKeyAction | null, target: EventTarget | null): boolean => {
    if (action === null) return false
    const at = lineOf(target instanceof Element ? target : null) ?? cursor.current ?? open
    switch (action) {
      case "next":
      case "previous": {
        // On a line, `List` moves; elsewhere the focus comes back to the line.
        focusLine(at ?? lineIds[0] ?? null)
        return true
      }
      case "toggle":
        if (at !== null) setOpen((current) => (current === at ? null : at))
        return true
      case "openPage": {
        const item = at === null ? undefined : known.current.get(at)
        if (item === undefined) return false
        keepReturn(item)
        navigate(item.href)
        return true
      }
      case "done": {
        const item = at === null ? undefined : known.current.get(at)
        if (item === undefined || item.done === null || lost) return false
        onDone(item.id)
        return true
      }
      case "snooze": {
        const item = at === null ? undefined : known.current.get(at)
        if (item === undefined || lost) return false
        setOpen(item.id)
        setSnoozing((current) => (current === item.id ? null : item.id))
        return true
      }
      case "admit":
        setShown(rankedIds)
        return true
      case "toCard": {
        const card = (target instanceof Element ? target : null)?.closest("[data-desk-card]")
        card?.querySelector<HTMLElement>("[tabindex='-1']")?.focus()
        return card !== null && card !== undefined
      }
      case "close": {
        if (open === null) return false
        setOpen(null)
        focusLine(open)
        return true
      }
    }
  }

  // The letters go through the registry of shortcuts, so that `g s` and the others still work; a
  // key held down is told by the last key pressed, which the registry does not pass on.
  const repeated = useRef(false)
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      repeated.current = event.repeat
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [])
  const latest = useRef(act)
  latest.current = act
  const letter = (key: string) => () =>
    void latest.current(
      deskKeyAction({
        key,
        mod: false,
        alt: false,
        shift: false,
        repeat: repeated.current,
        settling: answerSettling(),
        onRow: false,
        typing: false,
      }),
      document.activeElement,
    )
  const group = DeskWebMessages.text("shortcutsGroup")
  useShortcut(
    {
      id: "desk.next",
      keys: ["j"],
      scope: "list",
      group,
      label: DeskWebMessages.text("shortcut.next"),
      run: letter("j"),
    },
    [],
  )
  useShortcut(
    {
      id: "desk.previous",
      keys: ["k"],
      scope: "list",
      group,
      label: DeskWebMessages.text("shortcut.previous"),
      run: letter("k"),
    },
    [],
  )
  useShortcut(
    {
      id: "desk.done",
      keys: ["d"],
      scope: "list",
      group,
      label: DeskWebMessages.text("shortcut.done"),
      run: letter("d"),
    },
    [],
  )
  useShortcut(
    {
      id: "desk.snooze",
      keys: ["s"],
      scope: "list",
      group,
      label: DeskWebMessages.text("shortcut.snooze"),
      run: letter("s"),
    },
    [],
  )
  useShortcut(
    {
      id: "desk.admit",
      keys: ["u"],
      scope: "list",
      group,
      label: DeskWebMessages.text("shortcut.admit"),
      run: letter("u"),
    },
    [],
  )

  /** `Shift+Enter` before a line's own `Enter`, which `List` reads; `Escape` once a card let it be. */
  const pressOf = (event: KeyboardEvent<HTMLDivElement>) => ({
    key: event.key,
    mod: event.metaKey || event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    repeat: event.repeat,
    settling: answerSettling(),
    onRow: event.target instanceof HTMLElement && event.target.matches("li[data-list-index]"),
    typing: isTyping(event.target),
  })
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || !event.shiftKey) return
    if (act(deskKeyAction(pressOf(event)), event.target)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    if (act(deskKeyAction(pressOf(event)), event.target)) event.preventDefault()
  }

  const idsOf = (tier: AttentionTier, kind: "read" | "dismiss") =>
    order.filter((item) => item.tier === tier && item.done === kind).map((item) => item.id)
  const total = (tier: AttentionTier) => order.filter((item) => item.tier === tier).length

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the lines inside, as `List` reads them.
    <div
      ref={list}
      className={lost ? "flex flex-col gap-4 opacity-80" : "flex flex-col gap-4"}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const line = lineOf(event.target instanceof Element ? event.target : null)
        if (line !== null) cursor.current = line
      }}
    >
      {settled.above === 0 ? null : (
        <div role="status" className="flex items-center gap-2 text-small text-secondary">
          <Button
            variant="secondary"
            size="sm"
            icon={ArrowUp}
            shortcut="U"
            onClick={() => setShown(rankedIds)}
          >
            {t("newAbove", { count: settled.above })}
          </Button>
        </div>
      )}
      <List
        aria-label={t("list")}
        items={lines}
        getKey={(item) => item.id}
        grouped={(item) => item.tier}
        onOpen={(item) => setOpen((current) => (current === item.id ? null : item.id))}
        groupLabel={(name, _count, id) => {
          const tier = name as AttentionTier
          const kind = tier === "review" ? "read" : tier === "broken" ? "dismiss" : null
          const all = kind === null ? [] : idsOf(tier, kind)
          return (
            <TierHeading
              tier={tier}
              id={id}
              count={total(tier)}
              more={more.get(tier) ?? 0}
              onMore={() => setExpanded((before) => new Set([...before, tier]))}
              doneAll={all.length < 2 ? null : () => void doneOf(all)}
            />
          )
        }}
        renderRow={(item) => (
          <DeskRow
            item={item}
            first={item.id === firstId}
            open={item.id === open}
            gone={item.id === gone}
            onToggle={() => setOpen((current) => (current === item.id ? null : item.id))}
            onAnswered={onAnswered}
            onDone={onDone}
            snoozing={item.id === snoozing}
            onSnoozing={(on) => setSnoozing(on ? item.id : null)}
            onSnooze={onSnooze}
            onOpenPage={keepReturn}
          />
        )}
      />
      {error === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={error} />
        </p>
      )}
      <KeysHint />
    </div>
  )
}

/**
 * `#/`: the desk, every thing that waits for me in one list, ranked by the server: what stops if I
 * say nothing, what blocks a work, what starts on my yes, what is broken, what is done and unread.
 * Each line says what waits, and the first why it is first; I answer it in place, at the keyboard.
 */
const DeskPage = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("desk") } })
  const t = useT(DeskWebMessages)
  const view = useAtomValue(attentionAtom)
  // Nothing waits any more: no line to come back to, the way back from a page is spent.
  const setKept = useAtomSet(deskReturnAtom)
  const empty = AsyncResult.isSuccess(view) && view.value.items.length === 0
  useEffect(() => {
    if (empty) setKept(null)
  }, [empty, setKept])
  // What the header says: how many things wait, and when Claude stops next.
  const summary = (value: AttentionView) =>
    value.nextDeadline === null
      ? t("waiting", { count: value.items.length })
      : `${t("waiting", { count: value.items.length })} · ${t("nextStop", { at: value.nextDeadline })}`
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={AsyncResult.isSuccess(view) ? summary(view.value) : undefined}
          sticky={false}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <AutomationsWaiting />
        <AsyncContent
          state={loadableOf(view)}
          skeleton={<ListSkeleton rows={5} />}
          errorTitle={t("readFailed")}
        >
          {(value) =>
            value.items.length === 0 ? (
              <DeskZero view={value} />
            ) : (
              <>
                <DeskList view={value} />
                {value.snoozed.length === 0 ? null : <DeskSnoozed items={value.snoozed} />}
              </>
            )
          }
        </AsyncContent>
      </div>
    </Page>
  )
}

export default DeskPage
