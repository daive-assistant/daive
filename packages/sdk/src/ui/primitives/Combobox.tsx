import { Check, ChevronsUpDown, Plus, X } from "lucide-react"
import { Popover as RadixPopover } from "radix-ui"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { Highlight } from "../data/Highlight.tsx"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { MENU_ITEM, POPOVER_SURFACE } from "../overlay/surface.ts"
import type { LucideIcon, Size } from "../types.ts"
import { Chip } from "./Chip.tsx"
import {
  moveActive,
  namesAnOption,
  type Ranked,
  rankOptions,
  toggleValue,
} from "./comboboxOptions.ts"
import { FIELD_FRAME } from "./Input.tsx"
import { Spinner } from "./Spinner.tsx"

export interface ComboboxOption<V extends string> {
  readonly value: V
  /** What is shown and matched. */
  readonly label: string
  /** A second line, `small`. */
  readonly description?: ReactNode
  /** On the right, quiet: a kind, a count. */
  readonly meta?: ReactNode
  readonly icon?: LucideIcon | undefined
  /** Other words that find it (a branch's ticket, a kind's plural). */
  readonly keywords?: ReadonlyArray<string> | undefined
  /** Cannot be picked, and why: the second line; arrows skip it. */
  readonly disabledReason?: ReactNode
}

/** Options known at once, or searched as the person types (debounced, the previous search cancelled). */
export type ComboboxOptions<V extends string> =
  | ReadonlyArray<ComboboxOption<V>>
  | ((query: string, signal: AbortSignal) => Promise<ReadonlyArray<ComboboxOption<V>>>)

interface ComboboxBase<V extends string> {
  readonly options: ComboboxOptions<V>
  readonly placeholder?: string | undefined
  /** When nothing matches (default "Nothing matches."). */
  readonly emptyText?: ReactNode
  /** Lets the person add what they typed: returns the new value, or null to refuse it. */
  readonly creatable?: ((query: string) => V | null) | undefined
  /** The label of a chosen value that the options do not hold (async options). */
  readonly labelOf?: ((value: V) => string) | undefined
  /** Mono labels: branches, references. */
  readonly mono?: boolean | undefined
  readonly debounceMs?: number | undefined
  /** The list is open at first (a dialog's first field). */
  readonly defaultOpen?: boolean | undefined
  readonly size?: Size | undefined
  readonly invalid?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

export interface ComboboxSingleProps<V extends string> extends ComboboxBase<V> {
  readonly multiple?: false | undefined
  readonly value: V | null
  readonly onChange: (value: V | null) => void
}

export interface ComboboxMultipleProps<V extends string> extends ComboboxBase<V> {
  readonly multiple: true
  readonly value: ReadonlyArray<V>
  readonly onChange: (value: ReadonlyArray<V>) => void
}

export type ComboboxProps<V extends string> = ComboboxSingleProps<V> | ComboboxMultipleProps<V>

type Loaded<V extends string> =
  | { readonly status: "ready"; readonly options: ReadonlyArray<ComboboxOption<V>> }
  | { readonly status: "loading"; readonly options: ReadonlyArray<ComboboxOption<V>> }
  | { readonly status: "failed"; readonly options: ReadonlyArray<ComboboxOption<V>> }

/** A row of the list: an option, or the offer to add what was typed. */
type Entry<V extends string> =
  | { readonly type: "option"; readonly ranked: Ranked<ComboboxOption<V>> }
  | { readonly type: "create"; readonly value: V; readonly query: string }

const HEIGHTS: Readonly<Record<Size, string>> = {
  sm: "min-h-control-sm text-small",
  md: "min-h-control-md text-body",
  lg: "min-h-control-lg text-body",
}

const blocked = (reason: ReactNode) => reason !== undefined && reason !== null && reason !== ""

/**
 * A searchable choice, single or multiple: `role="combobox"` on the field, a
 * `listbox` under it, the active option told by `aria-activedescendant`. Arrows move (skipping
 * what cannot be picked), Enter picks, Esc closes, Backspace in an empty field removes the last
 * chosen value. Options may be searched as one types.
 */
export const Combobox = <V extends string>(props: ComboboxProps<V>) => {
  const {
    options,
    placeholder,
    emptyText,
    creatable,
    labelOf,
    mono = false,
    debounceMs = 150,
    defaultOpen = false,
    size = "md",
    invalid = false,
    disabled = false,
    id,
    className,
  } = props
  const t = useT(ComponentsMessages)
  const listId = useId()
  const ownId = useId()
  const inputId = id ?? ownId
  const input = useRef<HTMLInputElement | null>(null)
  const anchor = useRef<HTMLDivElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(defaultOpen)
  const [query, setQuery] = useState("")
  const [editing, setEditing] = useState(false)
  const [active, setActive] = useState(-1)
  const async = typeof options === "function"
  const [loaded, setLoaded] = useState<Loaded<V>>({
    status: async ? "loading" : "ready",
    options: [],
  })
  // Labels of every option seen, so that a chosen value keeps its label when a search drops it.
  const seen = useRef(new Map<V, string>())

  const chosen: ReadonlyArray<V> = props.multiple
    ? props.value
    : props.value === null
      ? []
      : [props.value]

  // Async options: search when open, after a pause, cancelling the previous search.
  useEffect(() => {
    if (typeof options !== "function" || !open) return
    const controller = new AbortController()
    setLoaded((previous) => ({ status: "loading", options: previous.options }))
    const timer = setTimeout(() => {
      options(editing ? query : "", controller.signal).then(
        (found) => {
          if (!controller.signal.aborted) setLoaded({ status: "ready", options: found })
        },
        () => {
          if (!controller.signal.aborted) setLoaded({ status: "failed", options: [] })
        },
      )
    }, debounceMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [options, open, query, editing, debounceMs])

  const pool = typeof options === "function" ? loaded.options : options
  for (const option of pool) seen.current.set(option.value, option.label)
  const label = (value: V) => seen.current.get(value) ?? labelOf?.(value) ?? value

  const typed = editing ? query : ""
  const entries: ReadonlyArray<Entry<V>> = useMemo(() => {
    // Searched options are already the server's answer to the query: keep its order.
    const ranked =
      typeof options === "function"
        ? pool.map((option) => ({ option, ranges: [] }))
        : rankOptions(pool, typed)
    const rows: Array<Entry<V>> = ranked.map((entry) => ({ type: "option", ranked: entry }))
    const trimmed = typed.trim()
    if (creatable !== undefined && trimmed !== "" && !namesAnOption(pool, trimmed)) {
      const created = creatable(trimmed)
      if (created !== null && !chosen.includes(created))
        rows.push({ type: "create", value: created, query: trimmed })
    }
    return rows
  }, [options, pool, typed, creatable, chosen])

  const enabled = entries.map((entry) =>
    entry.type === "create" ? true : !blocked(entry.ranked.option.disabledReason),
  )

  const openList = (at: "chosen" | "first" | "last" = "chosen") => {
    if (disabled) return
    setOpen(true)
    if (at === "last") setActive(moveActive(enabled, -1, "last"))
    else {
      const selected =
        at === "chosen"
          ? entries.findIndex(
              (entry) => entry.type === "option" && chosen.includes(entry.ranked.option.value),
            )
          : -1
      setActive(selected >= 0 ? selected : moveActive(enabled, -1, "first"))
    }
  }

  const close = () => {
    setOpen(false)
    setEditing(false)
    setQuery("")
    setActive(-1)
  }

  const pick = (entry: Entry<V>) => {
    const value = entry.type === "create" ? entry.value : entry.ranked.option.value
    if (entry.type === "create") seen.current.set(entry.value, entry.query)
    else if (blocked(entry.ranked.option.disabledReason)) return
    if (props.multiple) {
      props.onChange(toggleValue(props.value, value))
      setQuery("")
      setEditing(false)
      input.current?.focus()
    } else {
      props.onChange(value)
      close()
    }
  }

  // Keep the active option in view as the arrows move it.
  useEffect(() => {
    if (!open || active < 0) return
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [open, active])

  // Opened without a key (a click, `defaultOpen`, options just found): the chosen option is active.
  useEffect(() => {
    if (!open || editing || active >= 0) return
    const selected = entries.findIndex(
      (entry) => entry.type === "option" && chosen.includes(entry.ranked.option.value),
    )
    if (selected >= 0) setActive(selected)
  }, [open, editing, active, entries, chosen])

  // A new query makes its best match active.
  useEffect(() => {
    if (open && editing) setActive(moveActive(enabled, -1, "first"))
  }, [query, loaded])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault()
        if (!open || event.altKey) openList("chosen")
        else setActive(moveActive(enabled, active, 1))
        return
      case "ArrowUp":
        event.preventDefault()
        if (!open) openList("last")
        else setActive(moveActive(enabled, active, -1))
        return
      case "Enter": {
        if (!open) return
        event.preventDefault()
        const entry = entries[active]
        if (entry !== undefined) pick(entry)
        return
      }
      case "Escape":
        if (open) {
          event.preventDefault()
          event.stopPropagation()
          close()
        } else if (editing && query !== "") {
          event.preventDefault()
          event.stopPropagation()
          setQuery("")
          setEditing(false)
        }
        return
      case "Backspace":
        if (props.multiple && query === "" && props.value.length > 0) {
          event.preventDefault()
          props.onChange(props.value.slice(0, -1))
        }
        return
      case "Tab":
        if (open) close()
        return
    }
  }

  const single = !props.multiple
  const shownText = editing ? query : single && props.value !== null ? label(props.value) : ""
  const activeId = open && active >= 0 ? `${listId}-${active}` : undefined
  const empty = entries.length === 0

  return (
    <RadixPopover.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <RadixPopover.Anchor asChild>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a click on the frame focuses its field. */}
        <div
          ref={anchor}
          data-invalid={invalid ? "" : undefined}
          onMouseDown={(event) => {
            // A click on the frame (not on a chip's button) goes to the field.
            if (event.target === event.currentTarget) {
              event.preventDefault()
              input.current?.focus()
            }
          }}
          className={cx(
            "flex w-full cursor-text flex-wrap items-center gap-1 py-[3px] pr-1 pl-2",
            FIELD_FRAME,
            HEIGHTS[size],
            disabled &&
              "cursor-not-allowed border-subtle bg-sunken text-disabled hover:border-subtle",
            className,
          )}
        >
          {props.multiple
            ? props.value.map((value) => (
                <Chip
                  key={value}
                  mono={mono}
                  onRemove={
                    disabled
                      ? undefined
                      : () => props.onChange(props.value.filter((kept) => kept !== value))
                  }
                  removeLabel={t("removeValue", { value: label(value) })}
                >
                  {label(value)}
                </Chip>
              ))
            : null}
          <input
            ref={input}
            id={inputId}
            role="combobox"
            type="text"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            aria-invalid={invalid || undefined}
            aria-label={props["aria-label"]}
            aria-describedby={props["aria-describedby"]}
            placeholder={props.multiple && props.value.length > 0 ? undefined : placeholder}
            value={shownText}
            onChange={(event) => {
              setQuery(event.target.value)
              setEditing(true)
              if (!open) setOpen(true)
            }}
            onClick={() => {
              if (!open) openList("chosen")
            }}
            onBlur={(event) => {
              // Focus moving into the list (a scrollbar) is not leaving.
              if (list.current?.contains(event.relatedTarget as Node | null)) return
              close()
            }}
            onKeyDown={onKeyDown}
            className={cx(
              "h-6 min-w-[4ch] flex-1 bg-transparent px-0.5 outline-hidden placeholder:text-tertiary",
              "disabled:cursor-not-allowed",
              mono && "font-mono text-mono",
            )}
          />
          {single && props.value !== null && !disabled ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={t("clearValue")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                props.onChange(null)
                input.current?.focus()
              }}
              className={cx(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-tertiary",
                "hover:bg-hover hover:text-primary",
                focusRing,
              )}
            >
              <X aria-hidden className="size-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (open) close()
              else {
                input.current?.focus()
                openList("chosen")
              }
            }}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-tertiary hover:text-primary disabled:hover:text-tertiary"
          >
            <ChevronsUpDown aria-hidden className="size-3.5" />
          </button>
        </div>
      </RadixPopover.Anchor>
      <RadixPopover.Portal>
        <RadixPopover.Content
          ref={list}
          id={listId}
          role="listbox"
          aria-label={props["aria-label"]}
          aria-multiselectable={props.multiple || undefined}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (anchor.current?.contains(event.target as Node)) event.preventDefault()
          }}
          className={cx(
            POPOVER_SURFACE,
            "w-(--radix-popover-trigger-width) min-w-48 overflow-y-auto overscroll-contain p-1",
            "max-h-[min(320px,var(--radix-popover-content-available-height))]",
            "origin-(--radix-popover-content-transform-origin)",
          )}
        >
          {entries.map((entry, index) => (
            <Row
              key={entry.type === "create" ? `create-${entry.value}` : entry.ranked.option.value}
              id={`${listId}-${index}`}
              index={index}
              entry={entry}
              active={index === active}
              selected={entry.type === "option" && chosen.includes(entry.ranked.option.value)}
              multiple={props.multiple === true}
              mono={mono}
              onHover={() => {
                if (enabled[index] === true) setActive(index)
              }}
              onPick={() => pick(entry)}
            />
          ))}
          {loaded.status === "loading" && async ? (
            <div className="flex h-8 items-center gap-2 px-2 text-small text-secondary">
              <Spinner size={14} />
              {t("searching")}
            </div>
          ) : loaded.status === "failed" && async ? (
            <div className="px-2 py-1.5 text-small text-secondary">{t("searchFailed")}</div>
          ) : empty ? (
            <div className="px-2 py-1.5 text-small text-secondary">{emptyText ?? t("noMatch")}</div>
          ) : null}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}

const Row = <V extends string>({
  id,
  index,
  entry,
  active,
  selected,
  multiple,
  mono,
  onHover,
  onPick,
}: {
  readonly id: string
  readonly index: number
  readonly entry: Entry<V>
  readonly active: boolean
  readonly selected: boolean
  readonly multiple: boolean
  readonly mono: boolean
  readonly onHover: () => void
  readonly onPick: () => void
}) => {
  const t = useT(ComponentsMessages)
  const option = entry.type === "option" ? entry.ranked.option : null
  const reason = option?.disabledReason
  const isBlocked = blocked(reason)
  const Icon = entry.type === "create" ? Plus : option?.icon
  const detailed = option?.description !== undefined || isBlocked
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the field's (aria-activedescendant).
    <div
      id={id}
      role="option"
      tabIndex={-1}
      data-index={index}
      aria-selected={selected}
      aria-disabled={isBlocked || undefined}
      data-highlighted={active ? "" : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={onHover}
      onClick={onPick}
      className={cx(
        MENU_ITEM,
        detailed && "items-start",
        isBlocked ? "cursor-not-allowed text-disabled" : "cursor-pointer",
      )}
    >
      {multiple && entry.type === "option" ? (
        <span
          aria-hidden
          className={cx(
            "flex size-4 shrink-0 items-center justify-center rounded-sm border",
            detailed && "mt-0.5",
            selected ? "border-primary bg-primary text-primary-fg" : "border-control bg-raised",
          )}
        >
          {selected ? <Check className="size-3 [stroke-width:2.5]" /> : null}
        </span>
      ) : null}
      {Icon === undefined ? null : (
        <Icon
          aria-hidden
          className={cx(
            "size-4 shrink-0",
            detailed && "mt-0.5",
            isBlocked ? "text-disabled" : "text-secondary",
          )}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        {entry.type === "create" ? (
          <span className="truncate">{t("createValue", { value: entry.query })}</span>
        ) : (
          <Highlight
            text={entry.ranked.option.label}
            ranges={entry.ranked.ranges}
            className={cx("truncate", mono && "font-mono text-mono")}
          />
        )}
        {option?.description === undefined ? null : (
          <span className="text-small text-secondary">{option.description}</span>
        )}
        {isBlocked ? <span className="text-small text-tertiary">{reason}</span> : null}
      </span>
      {option?.meta === undefined ? null : (
        <span className="shrink-0 text-caption text-tertiary">{option.meta}</span>
      )}
      {!multiple && selected ? (
        <Check aria-hidden className="size-4 shrink-0 text-primary" />
      ) : null}
    </div>
  )
}
