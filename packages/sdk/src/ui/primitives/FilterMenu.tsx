import { Check, ChevronDown, Search } from "lucide-react"
import { Popover as RadixPopover } from "radix-ui"
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { POPOVER_SURFACE } from "../overlay/surface.ts"
import type { LucideIcon } from "../types.ts"
import { foldText } from "./comboboxOptions.ts"

export interface FilterMenuOption {
  readonly value: string
  readonly label: string
  /** Before the label, 16 px: an avatar, a color dot, a status icon. */
  readonly leading?: ReactNode
  /** How many rows it would leave, in grey at the right. */
  readonly count?: number | undefined
}

export interface FilterMenuProps {
  /** The dimension: "Project", "Reviewer". */
  readonly label: string
  readonly icon?: LucideIcon | undefined
  readonly options: ReadonlyArray<FilterMenuOption>
  /** `multiple`: any number checked; `single`: exactly one (a sort), said in the trigger. */
  readonly mode?: "multiple" | "single" | undefined
  readonly value: ReadonlyArray<string>
  readonly onChange: (value: ReadonlyArray<string>) => void
  /**
   * A search box over the options from this many on: by default always for a filter (v0's), never
   * for a sort (`single`).
   */
  readonly searchFrom?: number | undefined
  readonly align?: "start" | "end" | undefined
  readonly className?: string | undefined
}

/**
 * A filter of a list, v0's `MultiSelect` / `SingleSelect`: a 32 px trigger with its icon and label
 * ("Project: team/api" with one value, a violet count with several), and a menu of checkable
 * lines with what leads them and their counts, searchable when long. Arrows move, Space or Enter
 * checks, Esc closes.
 */
export const FilterMenu = ({
  label,
  icon: Icon,
  options,
  mode = "multiple",
  value,
  onChange,
  searchFrom,
  align = "start",
  className,
}: FilterMenuProps) => {
  const t = useT(ComponentsMessages)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const list = useRef<HTMLDivElement | null>(null)
  const single = mode === "single"
  const searchable = options.length >= (searchFrom ?? (single ? Number.POSITIVE_INFINITY : 1))
  const chosen = options.filter((option) => value.includes(option.value))
  const active = !single && value.length > 0
  const words = foldText(query.trim())
  const shown =
    words === "" ? options : options.filter((option) => foldText(option.label).includes(words))
  const toggle = (option: FilterMenuOption) => {
    if (single) {
      onChange([option.value])
      setOpen(false)
      return
    }
    onChange(
      value.includes(option.value)
        ? value.filter((one) => one !== option.value)
        : [...value, option.value],
    )
  }
  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const items = [...(list.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === "ArrowDown"
        ? Math.min(items.length - 1, at + 1)
        : at <= 0
          ? -1
          : Math.max(0, at - 1)
    if (next === -1) list.current?.querySelector<HTMLInputElement>("input")?.focus()
    else items[next]?.focus()
  }
  const [first] = chosen
  const summary = single
    ? (first?.label ?? "")
    : chosen.length === 1 && first !== undefined
      ? first.label
      : null
  return (
    <RadixPopover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery("")
      }}
    >
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          aria-haspopup="menu"
          className={cx(
            "group inline-flex h-control-md max-w-full shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-body font-medium whitespace-nowrap",
            "ring-1 ring-inset transition-colors duration-fast",
            active
              ? "bg-working-soft text-accent ring-working-line"
              : "text-secondary ring-field-line hover:bg-hover/60 hover:text-primary",
            // The focus ring takes the place of the line, not beside it (no double border).
            focusRing,
            "focus-visible:outline-offset-0 focus-visible:ring-transparent",
            className,
          )}
        >
          {Icon === undefined ? null : <Icon aria-hidden className="size-3.5 shrink-0" />}
          <span className="truncate">
            {summary === null ? label : t("filterValue", { label, value: summary })}
          </span>
          {!single && chosen.length > 1 ? (
            <span className="min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-accent-fg tabular-nums">
              {chosen.length}
            </span>
          ) : null}
          <ChevronDown
            aria-hidden
            className="size-3.5 shrink-0 opacity-60 transition-transform duration-fast group-data-[state=open]:rotate-180"
          />
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          className={cx(
            POPOVER_SURFACE,
            "flex max-h-(--radix-popover-content-available-height) w-72 flex-col overflow-hidden p-0 outline-hidden",
          )}
        >
          {searchable ? (
            <div className="border-b border-subtle p-2">
              <label className="flex h-control-sm items-center gap-2 rounded-md bg-field px-2 ring-1 ring-field-line ring-inset focus-within:ring-focus">
                <Search aria-hidden className="size-3.5 text-tertiary" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={move}
                  placeholder={t("filterSearch")}
                  aria-label={t("filterSearch")}
                  className="min-w-0 flex-1 bg-transparent text-small text-primary outline-hidden placeholder:text-tertiary"
                />
              </label>
            </div>
          ) : null}
          <div
            ref={list}
            role="menu"
            aria-label={label}
            onKeyDown={move}
            className="flex min-h-0 flex-col overflow-y-auto p-1"
          >
            {shown.length === 0 ? (
              <p className="px-2 py-3 text-center text-small text-tertiary">{t("noOptions")}</p>
            ) : (
              shown.map((option) => {
                const checked = value.includes(option.value)
                return (
                  // biome-ignore lint/a11y/useAriaPropsSupportedByRole: menuitemradio and menuitemcheckbox both take aria-checked.
                  <button
                    key={option.value}
                    type="button"
                    role={single ? "menuitemradio" : "menuitemcheckbox"}
                    aria-checked={checked}
                    onClick={() => toggle(option)}
                    className={cx(
                      "flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body text-primary",
                      "hover:bg-hover focus-visible:bg-hover focus-visible:outline-hidden",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cx(
                        "flex size-4 shrink-0 items-center justify-center",
                        single ? "" : "rounded ring-1 ring-control ring-inset",
                        !single && checked && "bg-accent ring-accent",
                      )}
                    >
                      {checked ? (
                        <Check
                          className={cx("size-3", single ? "text-accent" : "text-accent-fg")}
                        />
                      ) : null}
                    </span>
                    {option.leading === undefined ? null : (
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        {option.leading}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.count === undefined ? null : (
                      <span className="text-small text-tertiary tabular-nums">{option.count}</span>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
