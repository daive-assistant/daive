import { useT } from "@daive/sdk/i18n/react"
import { IconButton, Input } from "@daive/sdk/ui"
import { ArrowDown, ArrowUp, ListOrdered, PanelRightOpen, Search, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { TurnSummary } from "../conversation/Conversation.tsx"

/** The search of the conversation, as the bar shows it and steers it. */
export interface SearchState {
  readonly open: boolean
  readonly query: string
  readonly count: number
  /** The hit shown, from 0; `null` while none is. */
  readonly index: number | null
  readonly setQuery: (query: string) => void
  readonly step: (direction: 1 | -1) => void
  readonly close: () => void
  readonly start: () => void
}

/** The turns list under the bar: the most recent focused, Escape or a click outside closes it. */
const TurnsList = ({
  turns,
  onPick,
  onClose,
}: {
  readonly turns: ReadonlyArray<Turn>
  readonly onPick: (key: string) => void
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const list = useRef<HTMLDivElement>(null)
  // The latest `onClose`, a new one each render of the bar: read when a click outside happens.
  const close = useRef(onClose)
  close.current = onClose
  // Once, as it opens: the most recent turn shown and focused. A render of the conversation
  // under way (a turn streaming) must not take the focus or the scroll back.
  useEffect(() => {
    const buttons = list.current?.querySelectorAll("button")
    const last = buttons?.[buttons.length - 1]
    last?.scrollIntoView({ block: "nearest" })
    last?.focus()
    const onDown = (event: MouseEvent) => {
      if (list.current !== null && !list.current.parentElement?.contains(event.target as Node)) {
        close.current()
      }
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [])
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // Handled: a surface that listens for Escape on the window (an enlarged tile) leaves it.
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const buttons = [...(list.current?.querySelectorAll("button") ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[
      Math.max(0, Math.min(buttons.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))
    ]?.focus()
  }
  return (
    <div
      ref={list}
      role="menu"
      aria-label={t("turns")}
      onKeyDown={onKeyDown}
      className="absolute top-full left-0 z-20 mt-1 flex max-h-80 w-[36rem] max-w-[calc(100vw-6rem)] flex-col overflow-y-auto rounded-lg border border-default bg-overlay p-1 shadow-lg"
    >
      {turns.map((turn) => (
        <TurnSummary
          key={turn.key}
          turn={turn}
          title={t("turnOpen")}
          onClick={() => {
            onPick(turn.key)
            onClose()
          }}
        />
      ))}
    </div>
  )
}

/**
 * The turns bar, over the conversation: "Turns 4" and its list, the search of
 * the conversation, which turns the bar into its field; on its right, while the Activity panel is
 * hidden, the button that shows it.
 */
export const TurnsBar = ({
  turns,
  onPick,
  search,
  onShowActivity,
}: {
  readonly turns: ReadonlyArray<Turn>
  readonly onPick: (key: string) => void
  readonly search: SearchState
  /** Given while the Activity panel is hidden. */
  readonly onShowActivity?: (() => void) | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const showActivity =
    onShowActivity === undefined ? null : (
      <IconButton
        size="sm"
        icon={PanelRightOpen}
        label={t("activityShow")}
        onClick={onShowActivity}
      />
    )
  const [listOpen, setListOpen] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (search.open) field.current?.focus()
  }, [search.open])
  if (search.open) {
    return (
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-subtle px-2 text-small">
        <Input
          ref={field}
          size="sm"
          leading={<Search aria-hidden />}
          aria-label={t("searchConversation")}
          placeholder={t("searchPlaceholder")}
          value={search.query}
          onChange={(event) => search.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              event.stopPropagation()
              search.close()
            } else if (event.key === "Enter") {
              event.preventDefault()
              search.step(event.shiftKey ? -1 : 1)
            }
          }}
          className="h-7 max-w-80"
        />
        {search.query.trim() === "" ? null : search.count === 0 ? (
          <span className="text-tertiary">{t("searchNoHit")}</span>
        ) : (
          <span className="text-secondary tabular-nums" aria-live="polite">
            {search.index === null ? search.count : `${search.index + 1} / ${search.count}`}
          </span>
        )}
        <IconButton
          size="sm"
          icon={ArrowUp}
          label={t("searchPrevious")}
          disabled={search.count === 0}
          onClick={() => search.step(-1)}
        />
        <IconButton
          size="sm"
          icon={ArrowDown}
          label={t("searchNext")}
          disabled={search.count === 0}
          onClick={() => search.step(1)}
        />
        <IconButton
          size="sm"
          icon={X}
          label={t("searchClose")}
          className="ml-auto"
          onClick={search.close}
        />
        {showActivity}
      </div>
    )
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-2 text-small">
      <div className="relative">
        <button
          type="button"
          aria-expanded={listOpen}
          aria-haspopup="menu"
          disabled={turns.length === 0}
          title={t("turnsTitle", { count: turns.length })}
          onClick={() => setListOpen(!listOpen)}
          className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 aria-expanded:text-accent"
        >
          <ListOrdered aria-hidden className="size-3.5" />
          {t("turns")}
          <span className="text-tertiary tabular-nums">{turns.length}</span>
        </button>
        {listOpen ? (
          <TurnsList turns={turns} onPick={onPick} onClose={() => setListOpen(false)} />
        ) : null}
      </div>
      <IconButton
        size="sm"
        icon={Search}
        label={t("searchConversation")}
        shortcut="Mod+F"
        className="ml-auto"
        disabledReason={turns.length === 0 ? t("searchNothing") : undefined}
        onClick={search.start}
      />
      {showActivity}
    </div>
  )
}
