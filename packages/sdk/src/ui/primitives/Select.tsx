import { Check, ChevronsUpDown } from "lucide-react"
import { Select as RadixSelect } from "radix-ui"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { POPOVER_SURFACE } from "../overlay/surface.ts"
import type { LucideIcon, Size } from "../types.ts"
import { FIELD_FRAME } from "./Input.tsx"

export interface SelectOption<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly description?: ReactNode
  readonly icon?: LucideIcon | undefined
  /** Shown under the label; the option cannot be picked. */
  readonly disabledReason?: ReactNode
  /** Options with the same group are listed together under it. */
  readonly group?: string | undefined
}

export interface SelectProps<V extends string> {
  readonly value: V | null
  readonly onChange: (value: V) => void
  readonly options: ReadonlyArray<SelectOption<V>>
  readonly size?: Size | undefined
  readonly placeholder?: ReactNode
  readonly invalid?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
  /** A leading icon in the trigger (v0's model, effort and mode selects). */
  readonly icon?: LucideIcon | undefined
  /** The trigger's tooltip: when a change applies, why it is disabled. */
  readonly title?: string | undefined
}

const SIZES: Readonly<Record<Size, string>> = {
  sm: "h-control-sm gap-1.5 pr-1.5 pl-2 text-small",
  md: "h-control-md gap-2 pr-2 pl-2.5 text-body",
  lg: "h-control-lg gap-2 pr-2.5 pl-3 text-body",
}

/**
 * The trigger, which leaves `Mod+Enter` to the page: Radix opens the list on any `Enter` and marks
 * the key as handled, so the page's own act (start, save) would never hear it.
 */
const TriggerButton = ({ onKeyDown, ...props }: ComponentProps<"button">) => (
  <button
    type="button"
    {...props}
    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) return
      onKeyDown?.(event)
    }}
  />
)

/** A choice among a short fixed list. */
export const Select = <V extends string>({
  value,
  onChange,
  options,
  size = "md",
  placeholder,
  invalid = false,
  disabled = false,
  id,
  className,
  icon: Icon,
  title,
  ...aria
}: SelectProps<V>) => {
  const groups = groupsOf(options)
  return (
    <RadixSelect.Root
      {...(value === null ? {} : { value })}
      onValueChange={(next) => onChange(next as V)}
      disabled={disabled}
    >
      <RadixSelect.Trigger
        asChild
        id={id}
        title={title}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
        aria-invalid={invalid || undefined}
        data-invalid={invalid ? "" : undefined}
        className={cx(
          "inline-flex min-w-0 items-center justify-between text-left",
          FIELD_FRAME,
          "data-placeholder:text-tertiary",
          "disabled:cursor-not-allowed disabled:opacity-60",
          SIZES[size],
          className,
        )}
      >
        <TriggerButton>
          {Icon === undefined ? null : (
            <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          )}
          <span className="min-w-0 flex-1 truncate">
            <RadixSelect.Value placeholder={placeholder} />
          </span>
          <RadixSelect.Icon className="shrink-0 text-tertiary">
            <ChevronsUpDown aria-hidden className="size-3.5" />
          </RadixSelect.Icon>
        </TriggerButton>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className={cx(
            POPOVER_SURFACE,
            "max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width)",
            // Options with a sentence each read in a column, not one long line across the page.
            options.some((option) => option.description !== undefined) && "max-w-96",
            "origin-(--radix-select-content-transform-origin)",
          )}
        >
          <RadixSelect.Viewport className="p-1">
            {groups.map(([group, items], index) => (
              <RadixSelect.Group key={group ?? `ungrouped-${index}`}>
                {index > 0 ? <RadixSelect.Separator className="mx-1 my-1 h-px bg-subtle" /> : null}
                {group === undefined ? null : (
                  <RadixSelect.Label className="px-2 pt-1.5 pb-1 text-caption text-tertiary">
                    {group}
                  </RadixSelect.Label>
                )}
                {items.map((option) => (
                  <SelectItem key={option.value} option={option} />
                ))}
              </RadixSelect.Group>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  )
}

const SelectItem = <V extends string>({ option }: { readonly option: SelectOption<V> }) => {
  const Icon = option.icon
  const reason = option.disabledReason
  const blocked = reason !== undefined && reason !== null && reason !== ""
  return (
    <RadixSelect.Item
      value={option.value}
      disabled={blocked}
      className={cx(
        "relative flex cursor-default items-start gap-2 rounded-lg py-1.5 pr-8 pl-2.5 text-body outline-hidden select-none",
        "data-highlighted:bg-hover data-[state=checked]:font-medium",
        "data-disabled:cursor-not-allowed",
      )}
    >
      {Icon ? <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-secondary" /> : null}
      <span className="flex min-w-0 flex-col">
        <RadixSelect.ItemText>
          <span className={cx(blocked && "text-disabled")}>{option.label}</span>
        </RadixSelect.ItemText>
        {option.description === undefined ? null : (
          <span className="text-small text-secondary">{option.description}</span>
        )}
        {blocked ? <span className="text-small text-tertiary">{reason}</span> : null}
      </span>
      <RadixSelect.ItemIndicator className="absolute top-2 right-2 text-accent">
        <Check aria-hidden className="size-4" />
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  )
}

const groupsOf = <V extends string>(
  options: ReadonlyArray<SelectOption<V>>,
): ReadonlyArray<readonly [string | undefined, ReadonlyArray<SelectOption<V>>]> => {
  const order: Array<string | undefined> = []
  const byGroup = new Map<string | undefined, Array<SelectOption<V>>>()
  for (const option of options) {
    const list = byGroup.get(option.group)
    if (list === undefined) {
      order.push(option.group)
      byGroup.set(option.group, [option])
    } else list.push(option)
  }
  return order.map((group) => [group, byGroup.get(group) ?? []] as const)
}
