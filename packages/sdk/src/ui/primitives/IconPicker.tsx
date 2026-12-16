import { ChevronDown } from "lucide-react"
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Popover } from "../overlay/Popover.tsx"
import {
  ACTION_ICONS,
  type ActionIcon,
  actionIconEntry,
  DEFAULT_ACTION_ICON,
  ICON_CATEGORIES,
  type IconCategory,
  searchIcons,
} from "./actionIcons.ts"
import { Button } from "./Button.tsx"
import { IconMessages, IconWordsMessages } from "./iconMessages.ts"
import { SearchField } from "./SearchField.tsx"

/** The grid's rows: 10 icons each, what the up and down arrows move by. */
const COLUMNS = 10

/** A group of the grid: a category and its icons, or the results of a search (`null`). */
interface Group {
  readonly category: IconCategory | null
  readonly icons: ReadonlyArray<ActionIcon>
}

/** The rows the grid draws, group after group: what the up and down arrows move along. */
const rowsOf = (groups: ReadonlyArray<Group>): ReadonlyArray<ReadonlyArray<ActionIcon>> =>
  groups.flatMap((group) =>
    Array.from({ length: Math.ceil(group.icons.length / COLUMNS) }, (_, row) =>
      group.icons.slice(row * COLUMNS, (row + 1) * COLUMNS),
    ),
  )

/** A key that types a letter, which the search takes even from the grid. */
const typesALetter = (event: KeyboardEvent): boolean =>
  event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey

export interface IconPickerProps {
  /** A name of `ACTION_ICONS`; `null`: the default, ▶. */
  readonly value: string | null
  /** `null` when ▶ is picked: the default needs no name. */
  readonly onChange: (name: string | null) => void
  /** Its button's `id`, which a `<label for>` points to. */
  readonly id?: string | undefined
  /** The label that names it (a `Field`'s `labelId`): its name is that label, then the icon's. */
  readonly "aria-labelledby"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly size?: "sm" | "md" | undefined
}

/**
 * An icon among `ACTION_ICONS`, for an action's next-step button: a button showing the icon and
 * its name opens a search field over a grid of them, by category (`radiogroup`s: the arrows move,
 * Enter or a click picks and closes). Typing searches by name, by label and by the other words of
 * each icon, in the reader's language (`searchIcons`): Enter in the field picks the first found,
 * ↓ goes to the grid, and a letter typed in the grid goes back to the field. The name and the key
 * of the icon under the pointer or the focus show under the grid. A name the list does not hold
 * (written by hand) shows as ▶ and stays until another is picked.
 */
export const IconPicker = ({
  value,
  onChange,
  size = "md",
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
}: IconPickerProps) => {
  const t = useT(ComponentsMessages)
  const labelOf = useT(IconMessages)
  const wordsOf = useT(IconWordsMessages)
  const generated = useId()
  const ownId = id ?? generated
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState<ActionIcon | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const cells = useRef(new Map<string, HTMLButtonElement>())
  const chosen = actionIconEntry(value ?? DEFAULT_ACTION_ICON) ?? ACTION_ICONS[0]
  const searching = query.trim() !== ""
  const found = useMemo(
    () =>
      searchIcons(query, (icon) => ({
        label: labelOf(icon.name),
        words: wordsOf(icon.name),
        category: labelOf(`category.${icon.category}`),
      })),
    [query, labelOf, wordsOf],
  )
  const groups: ReadonlyArray<Group> = searching
    ? [{ category: null, icons: found }]
    : ICON_CATEGORIES.map((category) => ({
        category,
        icons: ACTION_ICONS.filter((icon) => icon.category === category),
      }))
  const flat = groups.flatMap((group) => group.icons)
  const rows = rowsOf(groups)
  // The one the Tab key reaches: the chosen one when it shows, else the first.
  const reachable = flat.includes(chosen) ? chosen : flat[0]

  // The chosen one shows when the grid opens, wherever it is in the list.
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      const cell = cells.current.get(chosen.name)
      const box = scroller.current
      if (cell === undefined || box === null) return
      box.scrollTop = Math.max(0, cell.offsetTop - box.clientHeight / 2)
    })
    return () => cancelAnimationFrame(frame)
  }, [open, chosen])

  const close = () => {
    setOpen(false)
    setQuery("")
    setShown(null)
  }
  const pick = (icon: ActionIcon) => {
    onChange(icon.name === DEFAULT_ACTION_ICON ? null : icon.name)
    close()
  }
  const focus = (icon: ActionIcon | undefined) => {
    if (icon !== undefined) cells.current.get(icon.name)?.focus()
  }
  const fromSearch = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      focus(reachable)
    } else if (event.key === "Enter") {
      event.preventDefault()
      const first = found[0]
      if (searching && first !== undefined) pick(first)
    }
  }
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const name = (document.activeElement as HTMLElement | null)?.dataset.icon
    const at = flat.findIndex((icon) => icon.name === name)
    const current = flat[at]
    if (current === undefined) return
    if (typesALetter(event)) {
      // The letter goes to the field, which takes the focus before it lands.
      search.current?.focus()
      return
    }
    const row = rows.findIndex((one) => one.includes(current))
    const column = rows[row]?.indexOf(current) ?? 0
    const inRow = (index: number) => {
      const target = rows[index]
      return target === undefined ? undefined : target[Math.min(column, target.length - 1)]
    }
    const target =
      event.key === "ArrowRight"
        ? flat[at + 1]
        : event.key === "ArrowLeft"
          ? flat[at - 1]
          : event.key === "ArrowDown"
            ? inRow(row + 1)
            : event.key === "ArrowUp"
              ? inRow(row - 1)
              : event.key === "Home"
                ? flat[0]
                : event.key === "End"
                  ? flat.at(-1)
                  : null
    if (target === null) return
    event.preventDefault()
    // Up from the first row goes back to the field.
    if (target === undefined && event.key === "ArrowUp") search.current?.focus()
    else focus(target)
  }
  const caption = shown ?? chosen
  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      aria-label={t("iconPicker")}
      trigger={
        <Button
          id={ownId}
          size={size}
          icon={chosen.icon}
          iconEnd={ChevronDown}
          aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${ownId}`}
          aria-describedby={describedBy}
          aria-haspopup="dialog"
        >
          {labelOf(chosen.name)}
        </Button>
      }
    >
      <div className="flex flex-col">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: ↓ and Enter in the search field, which takes no handler of its own. */}
        <div className="border-b border-subtle p-2" onKeyDown={fromSearch}>
          <SearchField
            ref={search}
            size="sm"
            value={query}
            onChange={setQuery}
            placeholder={t("iconSearch")}
            count={searching ? t("iconCount", { n: found.length }) : undefined}
          />
        </div>
        {/* One height whatever is found, so that the picker stays where it opened. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows between the radios of every group, which are buttons. */}
        <div
          ref={scroller}
          onKeyDown={move}
          className="relative h-64 overflow-y-auto px-2 pb-2"
          data-testid="icon-grid"
        >
          {flat.length === 0 ? (
            <p className="w-[356px] px-2 py-8 text-center text-small text-secondary">
              {t("iconNone")}
            </p>
          ) : (
            groups.map((group) => {
              const headingId = `${ownId}-${group.category ?? "found"}`
              return (
                <div key={group.category ?? "found"}>
                  {group.category === null ? (
                    <div className="h-2" />
                  ) : (
                    // Sticky while its icons scroll under it.
                    <div
                      id={headingId}
                      className="sticky top-0 z-10 bg-overlay px-1 pt-2.5 pb-1.5 text-caption font-medium text-tertiary"
                    >
                      {labelOf(`category.${group.category}`)}
                    </div>
                  )}
                  <div
                    role="radiogroup"
                    aria-labelledby={group.category === null ? undefined : headingId}
                    aria-label={group.category === null ? t("iconPicker") : undefined}
                    className="grid grid-cols-10 gap-1"
                  >
                    {group.icons.map((icon) => {
                      const on = icon === chosen
                      const Icon = icon.icon
                      return (
                        // biome-ignore lint/a11y/useSemanticElements: a native radio selects as the arrows move, and this one closes the picker when it is picked.
                        <button
                          key={icon.name}
                          ref={(element) => {
                            if (element === null) cells.current.delete(icon.name)
                            else cells.current.set(icon.name, element)
                          }}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          aria-label={labelOf(icon.name)}
                          data-icon={icon.name}
                          tabIndex={icon === reachable ? 0 : -1}
                          onClick={() => pick(icon)}
                          onFocus={() => setShown(icon)}
                          onPointerEnter={() => setShown(icon)}
                          className={cx(
                            "inline-flex size-8 scroll-mt-9 items-center justify-center rounded-md transition-colors duration-fast",
                            focusRing,
                            on
                              ? "bg-selected text-accent ring-1 ring-focus/60"
                              : "text-secondary hover:bg-hover hover:text-primary",
                          )}
                        >
                          <Icon aria-hidden className="size-4" />
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })
          )}
        </div>
        <div
          aria-hidden
          className="flex items-center justify-between gap-3 border-t border-subtle px-3 py-2"
        >
          <span className="truncate text-caption text-secondary">{labelOf(caption.name)}</span>
          <span className="shrink-0 font-mono text-mono-sm text-tertiary">{caption.name}</span>
        </div>
      </div>
    </Popover>
  )
}
