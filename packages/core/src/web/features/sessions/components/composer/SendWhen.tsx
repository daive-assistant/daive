import type { EventKind, SendWhenRequest, Session } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Kbd, Select, serverNow } from "@daive/sdk/ui"
import { eventKindsValueAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Search, Zap } from "lucide-react"
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react"
import { useSessionTargets } from "../../../runs/index.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type AtDeadline,
  DEFAULT_AT_DEADLINE,
  DEFAULT_LATEST,
  LATEST_CHOICES,
  type Latest,
  sendWhenChoicesOf,
  sendWhenRequestOf,
} from "../../model/sleepModel.ts"

const NO_KINDS: ReadonlyArray<EventKind> = []

/** What "Send when…" opens on: nothing chosen, or the condition of a message I edit. */
export interface SendWhenStart {
  readonly choice: string | null
  readonly latest: Latest
  readonly atDeadline: AtDeadline
}

export const SEND_WHEN_DEFAULTS: SendWhenStart = {
  choice: null,
  latest: DEFAULT_LATEST,
  atDeadline: DEFAULT_AT_DEADLINE,
}

/**
 * "Send when…", above the composer: the events that may happen to what the session works on
 * (`sendWhenChoicesOf`), found by what I type, then "At the latest" and "then". The composer keeps
 * my message. `↑` `↓` choose, `↵` queues it with that condition, `Tab` goes to "At the latest",
 * then "then", then back, `Esc` closes. An event only: a time of its own comes with the scheduled
 * tasks.
 */
export const SendWhen = ({
  session,
  start,
  onQueue,
  onClose,
}: {
  readonly session: Session
  readonly start: SendWhenStart
  readonly onQueue: (when: SendWhenRequest) => void
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const say = useText()
  const targets = useSessionTargets(session.id)
  const kinds = useAtomValue(eventKindsValueAtom) ?? NO_KINDS
  const [typed, setTyped] = useState("")
  const [latest, setLatest] = useState<Latest>(start.latest)
  const [then, setThen] = useState<AtDeadline>(start.atDeadline)
  const search = useRef<HTMLInputElement | null>(null)
  const thenBox = useRef<HTMLSpanElement | null>(null)
  const listId = useId()
  const groups = useMemo(
    () => sendWhenChoicesOf(targets, kinds, typed, (kind) => say(kind.label)),
    [targets, kinds, typed, say],
  )
  const choices = groups.flatMap((group) => group.choices)
  const [active, setActive] = useState(0)
  // Opened on a message I edit: its event is the one chosen.
  const startAt = start.choice === null ? -1 : choices.findIndex((one) => one.key === start.choice)
  const placed = useRef(false)
  useEffect(() => {
    if (placed.current || startAt === -1) return
    placed.current = true
    setActive(startAt)
  }, [startAt])
  const at = choices.length === 0 ? -1 : Math.min(active, choices.length - 1)
  const rowId = (index: number) => `${listId}-${index}`
  useEffect(() => {
    if (at !== -1) document.getElementById(rowId(at))?.scrollIntoView({ block: "nearest" })
  })

  const queue = (index: number) => {
    const choice = choices[index]
    if (choice === undefined) return
    onQueue(sendWhenRequestOf(choice, latest, then, serverNow()))
  }

  /**
   * Escape closes, wherever the focus is in it; the composer's own Escape (Stop) is not reached.
   * Tab from "then" goes back to the search field.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Tab from "then" goes back to the search field.
    if (
      event.key === "Tab" &&
      !event.shiftKey &&
      event.target instanceof Node &&
      thenBox.current?.contains(event.target) === true
    ) {
      event.preventDefault()
      search.current?.focus()
      return
    }
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (choices.length === 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      setActive((at + step + choices.length) % choices.length)
    }
    if (event.key === "Enter") {
      event.preventDefault()
      queue(at)
    }
  }

  const status =
    targets.length === 0 || (groups.length === 0 && typed.trim() === "")
      ? t("sendWhenNoTarget")
      : choices.length === 0
        ? t("sendWhenNoMatch")
        : null

  let index = -1
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes it from any of its fields.
    <div
      role="dialog"
      aria-label={t("sendWhen")}
      onKeyDown={onKeyDown}
      className="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-80 flex-col overflow-hidden rounded-xl border border-field-line bg-overlay text-primary shadow-md"
    >
      <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5">
        <Search aria-hidden className="size-4 shrink-0 text-secondary" />
        <input
          ref={search}
          // biome-ignore lint/a11y/noAutofocus: opened from the keyboard, it takes the keys at once.
          autoFocus
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value)
            setActive(0)
          }}
          onKeyDown={onSearchKey}
          placeholder={t("sendWhenSearch")}
          aria-label={t("sendWhenSearch")}
          role="combobox"
          aria-expanded={choices.length > 0}
          aria-controls={listId}
          aria-activedescendant={at === -1 ? undefined : rowId(at)}
          className="min-w-0 flex-1 bg-transparent py-1 text-body text-primary outline-hidden placeholder:text-tertiary"
        />
      </div>
      {status === null ? null : (
        <p role="status" className="px-3 py-2.5 text-small text-secondary">
          {status}
        </p>
      )}
      {choices.length === 0 ? null : (
        <div
          id={listId}
          role="listbox"
          aria-label={t("sendWhenList")}
          className="flex flex-col gap-px overflow-y-auto p-1"
        >
          {groups.map((group) => (
            // biome-ignore lint/a11y/useSemanticElements: a group of options inside a listbox.
            <div
              key={group.choices[0]?.key ?? group.target.label}
              role="group"
              aria-label={group.target.label}
            >
              <p className="px-2.5 pt-1.5 pb-0.5 text-caption font-medium text-secondary">
                {group.target.label}
              </p>
              {group.choices.map((choice) => {
                index += 1
                const mine = index
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the search field's (aria-activedescendant).
                  <div
                    key={choice.key}
                    id={rowId(mine)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={mine === at}
                    data-highlighted={mine === at ? "" : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => mine !== at && setActive(mine)}
                    onClick={() => queue(mine)}
                    className="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-body select-none data-highlighted:bg-hover"
                  >
                    <Zap aria-hidden className="size-4 shrink-0 text-secondary" />
                    <span className="min-w-0 truncate">{say(choice.event.label)}</span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-subtle px-3 py-1.5 text-small text-secondary">
        <span>{t("sendWhenLatest")}</span>
        <Select<Latest>
          size="sm"
          aria-label={t("sendWhenLatest")}
          value={latest}
          onChange={setLatest}
          options={LATEST_CHOICES.map((one) => ({
            value: one.value,
            label: t(`latest${one.value}` as const),
          }))}
        />
        <span>{t("sendWhenThen")}</span>
        <span ref={thenBox}>
          <Select<AtDeadline>
            size="sm"
            aria-label={t("sendWhenThen")}
            value={then}
            onChange={setThen}
            options={[
              { value: "ask", label: t("thenAsk") },
              { value: "send", label: t("thenSend") },
            ]}
          />
        </span>
        <span className="ml-auto hidden items-center gap-1 text-tertiary sm:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("sendWhenChoose")} · <Kbd>↵</Kbd>
          {t("sendWhenQueue")} · <Kbd>Esc</Kbd>
          {t("sendWhenClose")}
        </span>
      </div>
    </div>
  )
}
