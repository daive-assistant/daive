import { useT } from "@daive/sdk/i18n/react"
import { IconButton, Input } from "@daive/sdk/ui"
import { ArrowDown, ArrowUp, ChevronDown, ListOrdered, Search, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { TurnSummary } from "../conversation/Conversation.tsx"

/** The search of the conversation, as its field shows it and steers it. */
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

/**
 * The turns list under its button: the most recent focused, Escape or a click outside closes it.
 * Never wider than the surface it is drawn in (its container), a tile of 360 px included.
 */
const TurnsList = ({
  turns,
  onPick,
  onClose,
  align,
}: {
  readonly turns: ReadonlyArray<Turn>
  readonly onPick: (key: string) => void
  readonly onClose: () => void
  readonly align: "start" | "end"
}) => {
  const t = useT(SessionsWebMessages)
  const list = useRef<HTMLDivElement>(null)
  // The latest `onClose`, a new one each render of its owner: read when a click outside happens.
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
      className={`absolute top-full z-30 mt-1 flex max-h-80 w-[36rem] max-w-[calc(100cqw-1rem)] flex-col overflow-y-auto rounded-lg border border-default bg-overlay p-1 shadow-lg ${align === "end" ? "right-0" : "left-0"}`}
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
 * `Turns 6 ▾` and its list: a click shows that turn. In a narrow surface (its container under
 * 576 px), its icon and count alone. `align`: which edge the list keeps, `end` at the right of
 * the page's header.
 */
export const TurnsMenu = ({
  turns,
  onPick,
  align = "start",
}: {
  readonly turns: ReadonlyArray<Turn>
  readonly onPick: (key: string) => void
  readonly align?: "start" | "end"
}) => {
  const t = useT(SessionsWebMessages)
  const [open, setOpen] = useState(false)
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={turns.length === 0}
        title={t("turnsTitle", { count: turns.length })}
        onClick={() => setOpen(!open)}
        className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-small text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 aria-expanded:text-accent"
      >
        <ListOrdered aria-hidden className="size-3.5" />
        <span className="@max-[36rem]:sr-only">{t("turns")}</span>
        <span className="text-tertiary tabular-nums">{turns.length}</span>
        <ChevronDown aria-hidden className="size-3.5 text-tertiary @max-[36rem]:hidden" />
      </button>
      {open ? (
        <TurnsList turns={turns} onPick={onPick} onClose={() => setOpen(false)} align={align} />
      ) : null}
    </div>
  )
}

/**
 * The search of the conversation: its button (`Mod+F`) while closed; open, its field, the hits
 * and the steps between them.
 */
export const SearchField = ({
  search,
  searchable,
}: {
  readonly search: SearchState
  /** Whether there is anything to search: a conversation with a turn. */
  readonly searchable: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (search.open) field.current?.focus()
  }, [search.open])
  if (!search.open) {
    return (
      <IconButton
        size="sm"
        icon={Search}
        label={t("searchConversation")}
        shortcut="Mod+F"
        disabledReason={searchable ? undefined : t("searchNothing")}
        onClick={search.start}
      />
    )
  }
  return (
    <div className="flex min-w-0 items-center gap-1 text-small">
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
        className="h-7 w-56 min-w-0 shrink"
      />
      {search.query.trim() === "" ? null : search.count === 0 ? (
        <span className="shrink-0 text-tertiary">{t("searchNoHit")}</span>
      ) : (
        <span className="shrink-0 text-secondary tabular-nums" aria-live="polite">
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
      <IconButton size="sm" icon={X} label={t("searchClose")} onClick={search.close} />
    </div>
  )
}
