import { ArrowUpRight, ChevronRight } from "lucide-react"
import {
  createContext,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useId,
  useRef,
  useState,
} from "react"
import { cx, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { isMac } from "../internal/platform.ts"
import { ComponentsMessages } from "../messages.ts"
import { Checkbox } from "../primitives/Checkbox.tsx"
import { TONE_EDGE, TONE_EDGE_OF_ROW } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"
import { selectAllState, toggleAll } from "./listSelection.ts"

/** Which rows are selected, by key. */
export interface Selection {
  readonly selected: ReadonlySet<string>
  readonly onChange: (next: ReadonlySet<string>) => void
}

export interface ListProps<T> {
  readonly items: ReadonlyArray<T>
  readonly getKey: (item: T) => string
  /** One row, usually a `Row`. */
  readonly renderRow: (
    item: T,
    state: { readonly focused: boolean; readonly selected: boolean },
  ) => ReactNode
  /**
   * Rows get a checkbox, and the list a "Select all" box above them; `x` toggles,
   * Shift+`x` selects a range, Mod+A selects all.
   */
  readonly selection?: Selection | undefined
  /** `Enter` on a row: by default its link is followed. */
  readonly onOpen?: ((item: T) => void) | undefined
  readonly "aria-label": string
  /** Rows with the same group are listed under its name, in the order groups first appear. */
  readonly grouped?: ((item: T) => string) | undefined
  /**
   * How a group is named, instead of its name in v0's grey label: a tinted `GroupLabel` with its
   * count. Given the group's id, its row count and the id its list is labelled by.
   */
  readonly groupLabel?: ((group: string, count: number, id: string) => ReactNode) | undefined
  /** `card`: v0's list, a white box, radius 12, lines between; `plain`: the lines only. */
  readonly variant?: "card" | "plain" | undefined
  /** The checkbox's accessible name for a row ("Select fix-login"). */
  readonly selectLabel?: ((item: T) => string) | undefined
  readonly className?: string | undefined
}

const InList = createContext(false)

/** The tone line of the row inside, drawn by the list item so that it starts at the row's edge. */
const ROW_EDGE = cx(
  "has-[[data-row-tone]]:before:absolute has-[[data-row-tone]]:before:inset-y-1.5",
  "has-[[data-row-tone]]:before:left-0 has-[[data-row-tone]]:before:w-0.5",
  "has-[[data-row-tone]]:before:rounded-full",
  TONE_EDGE_OF_ROW,
)

/**
 * Rows as one tab stop (roving focus): arrows or `j` / `k` move, `Enter` opens, `a` opens the
 * row's actions, `x` selects, `Esc` clears the selection. With a selection, a "Select all" box heads the list, in the column of the rows' boxes.
 */
export const List = <T,>({
  items,
  getKey,
  renderRow,
  selection,
  onOpen,
  grouped,
  groupLabel,
  variant = "card",
  selectLabel,
  className,
  ...aria
}: ListProps<T>) => {
  const [focused, setFocused] = useState(0)
  const anchor = useRef<number | null>(null)
  const container = useRef<HTMLUListElement & HTMLDivElement>(null)
  const current = Math.min(focused, Math.max(0, items.length - 1))

  const focusAt = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index))
    setFocused(next)
    container.current?.querySelector<HTMLElement>(`[data-list-index="${next}"]`)?.focus()
  }

  const toggle = (index: number, range: boolean) => {
    if (selection === undefined) return
    const item = items[index]
    if (item === undefined) return
    const next = new Set(selection.selected)
    if (range && anchor.current !== null) {
      const [from, to] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
      for (const ranged of items.slice(from, to + 1)) next.add(getKey(ranged))
    } else {
      const key = getKey(item)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      anchor.current = index
    }
    selection.onChange(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
    // Keys typed in a field or on a button of the row belong to them.
    if (event.target !== event.currentTarget) return
    const mod = isMac() ? event.metaKey : event.ctrlKey
    const item = items[index]
    if (item === undefined) return
    switch (event.key) {
      case "ArrowDown":
      case "j":
        event.preventDefault()
        focusAt(index + 1)
        return
      case "ArrowUp":
      case "k":
        event.preventDefault()
        focusAt(index - 1)
        return
      case "Home":
        event.preventDefault()
        focusAt(0)
        return
      case "End":
        event.preventDefault()
        focusAt(items.length - 1)
        return
      case "Enter": {
        event.preventDefault()
        if (onOpen !== undefined) onOpen(item)
        else event.currentTarget.querySelector<HTMLElement>("[data-row-link]")?.click()
        return
      }
      case "a":
      case "A":
        if (mod && selection !== undefined) {
          event.preventDefault()
          selection.onChange(new Set(items.map(getKey)))
          return
        }
        if (!mod && !event.shiftKey) {
          const trigger = event.currentTarget.querySelector<HTMLElement>("[data-actions]")
          if (trigger !== null) {
            event.preventDefault()
            // A menu opens on a key, not on a synthetic click; a plain button on its click.
            trigger.focus()
            const opened = !trigger.dispatchEvent(
              new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
            )
            if (!opened) trigger.click()
          }
        }
        return
      case "x":
      case "X":
        if (selection !== undefined) {
          event.preventDefault()
          toggle(index, event.shiftKey)
        }
        return
      case "Escape":
        // A selection goes first; with none, Escape is the page's (a dialog, a search field).
        if (selection !== undefined && selection.selected.size > 0) {
          event.preventDefault()
          event.stopPropagation()
          anchor.current = null
          selection.onChange(new Set())
        }
        return
    }
  }

  const row = (item: T, index: number) => {
    const key = getKey(item)
    const selected = selection?.selected.has(key) ?? false
    return (
      <li
        key={key}
        tabIndex={index === current ? 0 : -1}
        data-list-index={index}
        data-selected={selected ? "" : undefined}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocused(index)
        }}
        onKeyDown={(event) => onKeyDown(event, index)}
        className={cx(
          "group/item relative flex items-center transition-colors duration-fast",
          "has-[[data-row-link]]:hover:bg-hover/60 data-selected:bg-selected/60",
          ROW_EDGE,
          focusRingInset,
          variant === "card" ? "focus-visible:rounded-[11px]" : "focus-visible:rounded-lg",
        )}
      >
        {selection === undefined ? null : (
          <div
            className="flex items-center self-stretch pl-4"
            onClickCapture={(event: MouseEvent) => {
              if (event.shiftKey) {
                event.preventDefault()
                event.stopPropagation()
                toggle(index, true)
              }
            }}
          >
            <Checkbox
              checked={selected}
              onChange={() => toggle(index, false)}
              aria-label={selectLabel?.(item) ?? key}
            />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {renderRow(item, { focused: index === current, selected })}
        </div>
      </li>
    )
  }

  const frame = cx(
    "flex flex-col",
    variant === "card"
      ? "divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
      : "divide-y divide-subtle",
    className,
  )

  const selectAll = (place: "head" | "above") =>
    selection === undefined || items.length === 0 ? null : (
      <SelectAll
        selection={selection}
        keys={items.map(getKey)}
        onToggle={() => {
          anchor.current = null
        }}
        className={cx(
          place === "head" && variant === "card" && "bg-sunken/60",
          // Above the groups' boxes, its box in their rows' column: past their 1 px border.
          place === "above" && variant === "card" && "pl-[17px]",
        )}
      />
    )

  return (
    <InList value={true}>
      {grouped === undefined ? (
        // The box heads the rows, inside the list's frame; the rows stay the list. The same tree
        // with or without it: a selection that arrives later (once the catalog is read) keeps the
        // rows, and a menu open on one of them, mounted.
        <div ref={container} className={frame}>
          {selectAll("head")}
          <ul aria-label={aria["aria-label"]} className="flex flex-col divide-y divide-subtle">
            {items.map(row)}
          </ul>
        </div>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a group of lists, not a form's fieldset.
        <div
          ref={container}
          role="group"
          aria-label={aria["aria-label"]}
          className="flex flex-col gap-5"
        >
          {selectAll("above")}
          {groupsOf(items, grouped).map(([group, entries]) => (
            <Group
              key={group}
              label={group}
              className={frame}
              heading={
                groupLabel === undefined
                  ? undefined
                  : (id: string) => groupLabel(group, entries.length, id)
              }
            >
              {entries.map(([item, index]) => row(item, index))}
            </Group>
          ))}
        </div>
      )}
    </InList>
  )
}

/**
 * "Select all": ticked when every row is selected, partly when some are; a click selects
 * every row, or none when all of them were. Its label starts where the rows' content does.
 */
const SelectAll = ({
  selection,
  keys,
  onToggle,
  className,
}: {
  readonly selection: Selection
  readonly keys: ReadonlyArray<string>
  readonly onToggle: () => void
  readonly className?: string | undefined
}) => {
  const t = useT(ComponentsMessages)
  const id = useId()
  return (
    <div className={cx("flex min-h-9 items-center gap-4 py-2 pr-4 pl-4", className)}>
      <Checkbox
        id={id}
        checked={selectAllState(selection.selected, keys)}
        onChange={() => {
          onToggle()
          selection.onChange(toggleAll(selection.selected, keys))
        }}
      />
      <label
        htmlFor={id}
        className="cursor-pointer text-small font-medium text-secondary select-none"
      >
        {t("selectAll")}
      </label>
    </div>
  )
}

const Group = ({
  label,
  className,
  heading,
  children,
}: {
  readonly label: string
  readonly className: string
  readonly heading?: ((id: string) => ReactNode) | undefined
  readonly children: ReactNode
}) => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      {heading === undefined ? (
        <h3
          id={id}
          className="px-1 text-caption font-semibold tracking-wider text-tertiary uppercase"
        >
          {label}
        </h3>
      ) : (
        heading(id)
      )}
      <ul aria-labelledby={id} className={className}>
        {children}
      </ul>
    </section>
  )
}

const groupsOf = <T,>(
  items: ReadonlyArray<T>,
  groupOf: (item: T) => string,
): ReadonlyArray<readonly [string, ReadonlyArray<readonly [T, number]>]> => {
  const groups = new Map<string, Array<readonly [T, number]>>()
  items.forEach((item, index) => {
    const group = groupOf(item)
    const list = groups.get(group)
    if (list === undefined) groups.set(group, [[item, index]])
    else list.push([item, index])
  })
  return [...groups.entries()]
}

export interface RowProps {
  /** The row opens this address: its title is the link, stretched over the row. */
  readonly href?: string | undefined
  /** Before the title, in a 20 px box: a kind icon, a status icon, an avatar. */
  readonly leading?: ReactNode
  readonly title: ReactNode
  /** Right after the title: small pills ("Draft", a status). */
  readonly badges?: ReactNode
  /** A meta line, 12 px; parts of an array are joined with a dot. */
  readonly meta?: ReactNode | ReadonlyArray<ReactNode>
  /** A second meta line under the first, joined the same way (a branch, a thread count). */
  readonly details?: ReactNode | ReadonlyArray<ReactNode>
  /** Right side, always shown: a status badge, a time. */
  readonly trailing?: ReactNode
  /** Right side, revealed on hover and focus (always on touch): buttons, a menu. */
  readonly actions?: ReactNode
  /**
   * At the far right, always shown, after the mark: the row's own buttons (a next step, a menu, a
   * link elsewhere), v0's action group, outside the row's link.
   */
  readonly controls?: ReactNode
  /**
   * The mark on hover, after what stays on the right and before the buttons (v0's): a chevron for
   * a page of Daive (default when the row has an `href`), an arrow for another site, or none.
   */
  readonly chevron?: "page" | "external" | false | undefined
  /** A 2 px line on the left in the tone's color. */
  readonly tone?: Tone | undefined
  /** A row that just arrived: a short accent flash. */
  readonly flash?: boolean | undefined
  /** `single` 44 px, `double` (title and meta); default from `meta`. */
  readonly density?: "single" | "double" | undefined
  readonly selected?: boolean | undefined
  /** The row of the page I am on: a violet wash and a 3 px violet bar on its left. */
  readonly current?: boolean | undefined
  /** A click on the row when it has no `href`. */
  readonly onClick?: (() => void) | undefined
  /** Full title on hover, when it truncates. */
  readonly titleHint?: string | undefined
  readonly className?: string | undefined
}

/** The dot between the parts of a meta line, v0's: a light middle dot. */
export const Dot = () => (
  <span aria-hidden className="text-disabled">
    ·
  </span>
)

// Measured on the row's text column, not on the window: a row whose right side holds a next step
// and its buttons has less room than its neighbours, and drops these parts rather than cutting
// every word of its line ("The pipeline is to rep… · 12… · settle").
const FROM = {
  sm: "hidden @sm:contents",
  md: "hidden @md:contents",
  lg: "hidden @lg:contents",
  xl: "hidden @xl:contents",
} as const

export interface MetaPartProps {
  /** Shown only when the row's text column is this wide (24, 28, 32, 36 rem): its dot goes too. */
  readonly from: keyof typeof FROM
  readonly children: ReactNode
}

/** A part of a meta line that a narrow row drops, with the dot before it (no "· ·"). */
export const MetaPart = ({ children }: MetaPartProps) => <>{children}</>

const joined = (line: ReactNode | ReadonlyArray<ReactNode>): ReactNode =>
  Array.isArray(line) ? (
    (line as ReadonlyArray<ReactNode>)
      .filter((part) => part !== null && part !== undefined && part !== false && part !== "")
      .map((part, index) => {
        const body = (
          <>
            {index > 0 ? <Dot /> : null}
            {/* A part marked `data-keep` (a reference, a size) never shrinks, one marked
                `data-hold` (what comes next) shrinks last: the others give way first. */}
            <span className="min-w-0 truncate has-[>[data-hold]]:shrink-[0.1] has-[>[data-keep]]:shrink-0">
              {part}
            </span>
          </>
        )
        return isValidElement<MetaPartProps>(part) && part.type === MetaPart ? (
          <span key={index} className={FROM[part.props.from]}>
            {body}
          </span>
        ) : (
          <Fragment key={index}>{body}</Fragment>
        )
      })
  ) : (
    <span className="min-w-0 truncate">{line}</span>
  )

// One meta line is 20 px whatever it holds, a chip (20 px there) or text: every two-line row of
// the app is 64 px, a run's as a session's.
const META =
  "mt-0.5 flex h-5 min-w-0 items-center gap-1.5 overflow-hidden text-small text-secondary [&_[data-chip]]:h-5"

/**
 * One line of a list, v0's anatomy: a 20 px leading box, the title (14 px, medium) and its pills,
 * a 12 px meta line and an optional details line, then what stays on the right, the actions on
 * hover and a chevron.
 */
export const Row = ({
  href,
  leading,
  title,
  badges,
  meta,
  details,
  trailing,
  actions,
  controls,
  chevron,
  tone,
  flash = false,
  density,
  selected = false,
  current = false,
  onClick,
  titleHint,
  className,
}: RowProps) => {
  const inList = useContext(InList)
  const double = density === undefined ? meta !== undefined : density === "double"
  const mark = chevron ?? (href !== undefined ? "page" : false)
  const Mark = mark === "external" ? ArrowUpRight : ChevronRight
  const stretched = "after:absolute after:inset-0 after:content-['']"
  const titleClass = "min-w-0 truncate text-body font-medium text-primary outline-hidden"
  return (
    <div
      data-selected={selected ? "" : undefined}
      data-current={current ? "" : undefined}
      data-row-tone={tone}
      aria-current={current ? "page" : undefined}
      className={cx(
        "group/row relative flex min-w-0 items-center gap-3 px-4 transition-colors duration-fast",
        double ? "min-h-row-double py-3" : "min-h-row py-2.5",
        // In a list, the list item paints hover, selection and tone across the whole row.
        !inList && (href !== undefined || onClick !== undefined) && "hover:bg-hover/60",
        !inList && "data-selected:bg-selected/60",
        current && "bg-selected shadow-[inset_3px_0_0] shadow-accent",
        !inList &&
          tone !== undefined &&
          cx(
            "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full",
            TONE_EDGE[tone],
          ),
        flash && "animate-flash",
        className,
      )}
    >
      {leading === undefined ? null : (
        <span className="flex size-5 shrink-0 items-center justify-center text-secondary">
          {leading}
        </span>
      )}
      <div className="@container flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-2">
          {href !== undefined ? (
            <a
              href={href}
              data-row-link=""
              title={titleHint}
              tabIndex={inList ? -1 : undefined}
              className={cx(titleClass, stretched, !inList && focusRingInset)}
            >
              {title}
            </a>
          ) : onClick !== undefined ? (
            <button
              type="button"
              data-row-link=""
              title={titleHint}
              onClick={onClick}
              tabIndex={inList ? -1 : undefined}
              className={cx(titleClass, "text-left", stretched, !inList && focusRingInset)}
            >
              {title}
            </button>
          ) : (
            <span title={titleHint} className={titleClass}>
              {title}
            </span>
          )}
          {badges === undefined ? null : (
            <span className="relative z-[1] flex shrink-0 items-center gap-1.5">{badges}</span>
          )}
        </div>
        {meta === undefined ? null : <span className={META}>{joined(meta)}</span>}
        {details === undefined ? null : <span className={META}>{joined(details)}</span>}
      </div>
      {trailing === undefined ? null : (
        <span className="relative z-[1] flex shrink-0 items-center gap-2 text-small text-secondary">
          {trailing}
        </span>
      )}
      {mark === false ? null : (
        <Mark
          aria-hidden
          className={cx(
            "size-4 shrink-0 text-tertiary opacity-0 transition-opacity duration-fast",
            "group-hover/row:opacity-100 group-focus-visible/item:opacity-100",
          )}
        />
      )}
      {actions === undefined ? null : (
        <span
          className={cx(
            "relative z-[1] flex shrink-0 items-center gap-1",
            "opacity-0 transition-opacity duration-fast",
            "group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-focus-within/item:opacity-100",
            "[@media(hover:none)]:opacity-100 has-[[data-state=open]]:opacity-100",
          )}
        >
          {actions}
        </span>
      )}
      {controls === undefined ? null : (
        <span className="relative z-[1] -mr-1 flex shrink-0 items-center gap-1">{controls}</span>
      )}
    </div>
  )
}
