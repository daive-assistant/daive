import { Check, ChevronRight, Search, TriangleAlert } from "lucide-react"
import { DropdownMenu } from "radix-ui"
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from "react"
import { cx } from "../internal/cx.ts"
import { Input } from "../primitives/Input.tsx"
import { KeyCombo } from "../primitives/Kbd.tsx"
import { TINT_TEXT } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"
import { MENU_ITEM, POPOVER_SURFACE } from "./surface.ts"

/** One action of a menu. */
export interface MenuAction {
  readonly type?: "item" | undefined
  readonly key: string
  readonly label: ReactNode
  readonly icon?: LucideIcon | undefined
  /** The icon in its kind's tint (v0's actions menu), instead of grey. */
  readonly tint?: Tint | undefined
  /** A second line, `small`. */
  readonly description?: ReactNode
  /** The whole description on hover, when the menu shows it only on the active item. */
  readonly hint?: string | undefined
  /** A key combination shown on the right; the page binds it. */
  readonly shortcut?: string | undefined
  /** Cannot be chosen, and why: shown as the second line, still reachable by arrows. */
  readonly disabledReason?: ReactNode
  /** Cannot be chosen, its reason said once for the menu (`MenuProps.note`); `hint` repeats it. */
  readonly disabled?: boolean | undefined
  readonly tone?: "danger" | undefined
  /** Shown as ticked: a choice in the menu (sort, view). */
  readonly checked?: boolean | undefined
  readonly onSelect?: (() => void) | undefined
  /** A link: opens this address. */
  readonly href?: string | undefined
  /** A sub-menu. */
  readonly items?: ReadonlyArray<MenuEntry> | undefined
}

export type MenuEntry =
  | MenuAction
  | { readonly type: "separator"; readonly key: string }
  | {
      readonly type: "label"
      readonly key: string
      readonly label: ReactNode
      /** `accent`: v0's violet heading of what is recommended. */
      readonly tone?: "accent" | undefined
    }

/** A field at the top of a menu that filters its items: the caller filters `items` by `value`. */
export interface MenuFilter {
  readonly value: string
  readonly onChange: (value: string) => void
  /** What it filters, e.g. "Filter" (also its name for screen readers). */
  readonly placeholder: string
}

export interface MenuProps {
  /** What opens it: a `Button` or an `IconButton`. */
  readonly trigger: ReactElement
  readonly items: ReadonlyArray<MenuEntry>
  readonly align?: "start" | "center" | "end" | undefined
  readonly side?: "top" | "right" | "bottom" | "left" | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
  /** Names the menu when its trigger's name is not enough. */
  readonly "aria-label"?: string | undefined
  /**
   * A filter field on top, focused when the menu opens: typing filters instead of jumping to an
   * item, `↓` goes to the items, `Enter` chooses the first one that can be chosen.
   */
  readonly filter?: MenuFilter | undefined
  /** `content` (default): as wide as its items, 192 to 320 px; `wide`: 340 px; `actions`: 320 px. */
  readonly width?: "content" | "wide" | "actions" | undefined
  /** A line on top saying what the menu acts on ("Run on team/api!42"). */
  readonly title?: ReactNode
  /**
   * Said once on top, for the items it greys (`disabled`): why they cannot run ("No workspace follows team/web"), with what lifts it ("Add a workspace").
   */
  readonly note?:
    | {
        readonly text: ReactNode
        readonly action?:
          | { readonly label: ReactNode; readonly href?: string; readonly onSelect?: () => void }
          | undefined
      }
    | undefined
  /**
   * `always` (default): every item shows its description; `active`: only the item under the
   * pointer or the arrows, on one truncated line (v0's actions menu).
   */
  readonly descriptions?: "always" | "active" | undefined
  readonly className?: string | undefined
}

/** The items of the menu `node` is in, that can be chosen. */
const choosable = (node: HTMLElement): ReadonlyArray<HTMLElement> => [
  ...(node
    .closest("[data-radix-menu-content]")
    ?.querySelectorAll<HTMLElement>(
      "[role=menuitem]:not([aria-disabled=true]):not([data-disabled])",
    ) ?? []),
]

const FilterField = ({
  filter,
  compact,
}: {
  readonly filter: MenuFilter
  readonly compact: boolean
}) => {
  const field = useRef<HTMLInputElement | null>(null)
  // Radix focuses the menu as it opens: the field takes the focus right after.
  useEffect(() => {
    const frame = requestAnimationFrame(() => field.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      event.stopPropagation()
      choosable(event.currentTarget)[0]?.focus()
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      event.stopPropagation()
      choosable(event.currentTarget)[0]?.click()
      return
    }
    // Esc closes the menu; every other key is the field's, never the menu's typeahead.
    if (event.key !== "Escape") event.stopPropagation()
  }
  if (compact) {
    // v0's: a 28 px field on a grey fill, no line under it.
    return (
      <div className="sticky top-0 z-10 bg-overlay pb-1">
        <input
          ref={field}
          value={filter.value}
          placeholder={filter.placeholder}
          aria-label={filter.placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => filter.onChange(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-7 w-full rounded-md border border-field-line bg-field-hover px-2 text-small text-primary outline-hidden placeholder:text-tertiary focus:border-accent focus:ring-2 focus:ring-focus/25"
        />
      </div>
    )
  }
  return (
    <div className="sticky top-0 z-10 -mx-1 -mt-1 mb-1 border-b border-subtle bg-overlay p-1.5">
      <Input
        ref={field}
        size="sm"
        leading={<Search aria-hidden />}
        value={filter.value}
        placeholder={filter.placeholder}
        aria-label={filter.placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => filter.onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}

/**
 * A dropdown menu (Radix): arrows, typeahead, Esc, sub-menus. Items are 32 px with an icon, a
 * label, a description, a shortcut; one that cannot be chosen says why and stays reachable. With a
 * `filter`, typing filters it.
 */
export const Menu = ({
  trigger,
  items,
  align = "start",
  side = "bottom",
  open,
  onOpenChange,
  filter,
  width = "content",
  title,
  note,
  descriptions = "always",
  className,
  ...aria
}: MenuProps) => (
  <DropdownMenu.Root
    {...(open === undefined ? {} : { open })}
    {...(onOpenChange === undefined ? {} : { onOpenChange })}
  >
    <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        loop
        aria-label={aria["aria-label"]}
        onKeyDown={(event) => {
          // A letter typed on an item goes to the filter, not to the typeahead.
          if (filter === undefined || event.key.length !== 1) return
          if (event.ctrlKey || event.metaKey || event.altKey || event.key === " ") return
          event.preventDefault()
          filter.onChange(`${filter.value}${event.key}`)
          event.currentTarget.querySelector<HTMLInputElement>("input")?.focus()
        }}
        className={cx(
          POPOVER_SURFACE,
          "max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto p-1",
          width === "wide"
            ? "w-[340px] max-w-[calc(100vw-16px)]"
            : width === "actions"
              ? "w-80 max-w-[calc(100vw-16px)] p-1.5"
              : "min-w-48 max-w-80",
          "origin-(--radix-dropdown-menu-content-transform-origin)",
          className,
        )}
      >
        {title === undefined ? null : (
          <div className="px-1.5 pt-1 pb-1.5 text-small font-medium text-secondary">{title}</div>
        )}
        {filter === undefined ? null : (
          <FilterField filter={filter} compact={width === "actions"} />
        )}
        {note === undefined ? null : <MenuNote note={note} />}
        <Entries items={items} activeOnly={descriptions === "active"} />
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
)

/** The menu's one note: why its greyed items cannot run, and the way out, as an item of its own. */
const MenuNote = ({ note }: { readonly note: NonNullable<MenuProps["note"]> }) => (
  <>
    <div className="flex items-start gap-2 rounded-md bg-waiting-soft px-2 py-1.5 text-small text-primary">
      <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-waiting-dot" />
      <span className="min-w-0">{note.text}</span>
    </div>
    {note.action === undefined ? null : (
      <Item
        entry={{
          key: "note-action",
          label: <span className="font-medium text-accent">{note.action.label}</span>,
          ...(note.action.href === undefined ? {} : { href: note.action.href }),
          ...(note.action.onSelect === undefined ? {} : { onSelect: note.action.onSelect }),
        }}
        activeOnly={false}
      />
    )}
    <DropdownMenu.Separator className="-mx-1.5 my-1 h-px bg-subtle" />
  </>
)

const Entries = ({
  items,
  activeOnly = false,
}: {
  readonly items: ReadonlyArray<MenuEntry>
  readonly activeOnly?: boolean
}) =>
  items.map((entry) => {
    if (entry.type === "separator") {
      return <DropdownMenu.Separator key={entry.key} className="-mx-1 my-1 h-px bg-subtle" />
    }
    if (entry.type === "label") {
      return (
        <DropdownMenu.Label
          key={entry.key}
          className={cx(
            "px-2 pt-2 pb-1 text-caption",
            entry.tone === "accent" ? "font-medium text-accent" : "text-tertiary",
          )}
        >
          {entry.label}
        </DropdownMenu.Label>
      )
    }
    if (entry.items !== undefined) {
      const Icon = entry.icon
      return (
        <DropdownMenu.Sub key={entry.key}>
          <DropdownMenu.SubTrigger className={MENU_ITEM}>
            {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-secondary" /> : null}
            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
          </DropdownMenu.SubTrigger>
          <DropdownMenu.Portal>
            <DropdownMenu.SubContent
              sideOffset={6}
              alignOffset={-5}
              collisionPadding={8}
              className={cx(
                POPOVER_SURFACE,
                "min-w-48 max-w-80 p-1 origin-(--radix-dropdown-menu-content-transform-origin)",
              )}
            >
              <Entries items={entry.items} activeOnly={activeOnly} />
            </DropdownMenu.SubContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Sub>
      )
    }
    return <Item key={entry.key} entry={entry} activeOnly={activeOnly} />
  })

const Item = ({
  entry,
  activeOnly,
}: {
  readonly entry: MenuAction
  readonly activeOnly: boolean
}) => {
  const reasonId = useId()
  const Icon = entry.icon
  const reason = entry.disabledReason
  const said = reason !== undefined && reason !== null && reason !== ""
  // Greyed with its reason under it, or greyed with the menu's note saying why.
  const blocked = said || entry.disabled === true
  const danger = entry.tone === "danger"
  const body = (
    <>
      {entry.checked !== undefined ? (
        <span className="flex size-4 shrink-0 items-center justify-center">
          {entry.checked ? <Check aria-hidden className="size-4" /> : null}
        </span>
      ) : Icon ? (
        <Icon
          aria-hidden
          className={cx(
            "size-4 shrink-0",
            danger
              ? "text-danger"
              : entry.tint !== undefined
                ? TINT_TEXT[entry.tint]
                : blocked
                  ? "text-disabled"
                  : "text-secondary",
          )}
        />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{entry.label}</span>
        {entry.description === undefined || (blocked && activeOnly) ? null : activeOnly ? (
          <span className="hidden truncate text-small text-secondary group-data-highlighted/item:block">
            {entry.description}
          </span>
        ) : (
          <span className="line-clamp-2 text-small text-secondary">{entry.description}</span>
        )}
        {said ? (
          <span
            id={reasonId}
            className={cx("text-small", activeOnly ? "text-waiting" : "text-tertiary")}
          >
            {reason}
          </span>
        ) : null}
      </span>
      {said && activeOnly ? (
        <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-waiting" />
      ) : null}
      {entry.shortcut === undefined ? null : (
        <KeyCombo keys={entry.shortcut} className="ml-4 shrink-0" />
      )}
    </>
  )
  const className = cx(
    MENU_ITEM,
    "group/item",
    ((entry.description !== undefined && !activeOnly) || said) && "items-start [&>svg]:mt-0.5",
    danger && !blocked && "text-danger data-highlighted:bg-danger-soft",
    blocked && (activeOnly ? "cursor-not-allowed opacity-50" : "cursor-not-allowed text-disabled"),
  )
  const props = {
    className,
    title: entry.hint,
    "aria-disabled": blocked || undefined,
    "aria-describedby": said ? reasonId : undefined,
    onSelect: (event: Event) => {
      // Blocked items stay reachable so that their reason is read; choosing one does nothing.
      if (blocked) event.preventDefault()
      else entry.onSelect?.()
    },
  }
  if (entry.checked !== undefined) {
    return (
      <DropdownMenu.CheckboxItem {...props} checked={entry.checked}>
        {body}
      </DropdownMenu.CheckboxItem>
    )
  }
  if (entry.href !== undefined && !blocked) {
    return (
      <DropdownMenu.Item {...props} asChild>
        <a href={entry.href}>{body}</a>
      </DropdownMenu.Item>
    )
  }
  return <DropdownMenu.Item {...props}>{body}</DropdownMenu.Item>
}
