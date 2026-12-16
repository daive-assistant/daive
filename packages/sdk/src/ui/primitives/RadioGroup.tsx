import { Check, Info } from "lucide-react"
import { RadioGroup as RadixRadioGroup } from "radix-ui"
import { type ReactNode, useId } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import type { LucideIcon } from "../types.ts"

export interface RadioOption<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly description?: ReactNode
  readonly icon?: LucideIcon | undefined
  /** Cannot be picked, and why: shown under the label. */
  readonly disabledReason?: ReactNode
  /** `cards`: something drawn at the right of the description (v0's effort bars). */
  readonly aside?: ReactNode
}

export interface RadioGroupProps<V extends string> {
  readonly value: V | null
  readonly onChange: (value: V) => void
  readonly options: ReadonlyArray<RadioOption<V>>
  /** `list`: a dot and its label; `cards`: selectable cards, the chosen one outlined. */
  readonly variant?: "list" | "cards" | undefined
  /**
   * Cards side by side (1 by default, 2 or 3 from 640 px of container); 5 and 6 (v0's model and
   * effort cards): 3 from 480 px, all from 640 px.
   */
  readonly columns?: 1 | 2 | 3 | 5 | 6 | undefined
  readonly orientation?: "vertical" | "horizontal" | undefined
  readonly disabled?: boolean | undefined
  readonly name?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-labelledby"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

const COLUMNS = {
  1: "",
  2: "@[640px]:grid-cols-2",
  3: "@[640px]:grid-cols-3",
  5: "grid-cols-2 @[480px]:grid-cols-3 @[640px]:grid-cols-5",
  6: "grid-cols-2 @[480px]:grid-cols-3 @[640px]:grid-cols-6",
} as const

/**
 * One choice among a few, all described (Radix: arrows move and choose). Checked is the primary
 * fill with its mark, unchecked the control outline, as Checkbox.
 */
export const RadioGroup = <V extends string>({
  value,
  onChange,
  options,
  variant = "list",
  columns = 1,
  orientation = "vertical",
  disabled = false,
  name,
  className,
  ...aria
}: RadioGroupProps<V>) => {
  const cards = variant === "cards"
  return (
    <div className={cx(cards && "@container", className)}>
      <RadixRadioGroup.Root
        value={value ?? ""}
        onValueChange={(next) => onChange(next as V)}
        orientation={orientation}
        disabled={disabled}
        name={name}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        aria-describedby={aria["aria-describedby"]}
        className={cx(
          cards
            ? cx("grid gap-2", COLUMNS[columns])
            : orientation === "horizontal"
              ? "flex flex-wrap gap-x-5 gap-y-2"
              : "flex flex-col gap-2.5",
        )}
      >
        {options.map((option) =>
          cards ? (
            <CardOption key={option.value} option={option} />
          ) : (
            <ListOption key={option.value} option={option} />
          ),
        )}
      </RadixRadioGroup.Root>
    </div>
  )
}

const DOT = cx(
  "relative flex size-4 shrink-0 items-center justify-center rounded-full",
  "border border-control bg-field shadow-xs transition-colors duration-instant",
  "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
  "data-disabled:border-default data-disabled:bg-sunken data-disabled:data-[state=checked]:bg-strong",
  "data-disabled:data-[state=checked]:border-strong",
)

const Indicator = () => (
  <RadixRadioGroup.Indicator className="size-1.5 rounded-full bg-primary-fg" />
)

const reasonOf = (reason: ReactNode) => reason !== undefined && reason !== null && reason !== ""

const ListOption = <V extends string>({ option }: { readonly option: RadioOption<V> }) => {
  const id = useId()
  const blocked = reasonOf(option.disabledReason)
  const described = option.description !== undefined || blocked
  return (
    <div className="flex items-start gap-2.5">
      <span className="flex h-5 items-center">
        <RadixRadioGroup.Item
          id={id}
          value={option.value}
          disabled={blocked}
          aria-describedby={described ? `${id}-d` : undefined}
          className={cx(
            DOT,
            "before:absolute before:-inset-1 before:content-['']",
            "not-data-disabled:hover:border-strong data-disabled:cursor-not-allowed",
            focusRing,
          )}
        >
          <Indicator />
        </RadixRadioGroup.Item>
      </span>
      <span className="flex min-w-0 flex-col">
        <label
          htmlFor={id}
          className={cx(
            "text-body",
            blocked ? "cursor-not-allowed text-disabled" : "cursor-pointer text-primary",
          )}
        >
          {option.label}
        </label>
        {described ? (
          <span id={`${id}-d`} className="text-small text-secondary">
            {option.description}
            {option.description !== undefined && blocked ? " " : null}
            {blocked ? <span className="text-tertiary">{option.disabledReason}</span> : null}
          </span>
        ) : null}
      </span>
    </div>
  )
}

const CardOption = <V extends string>({ option }: { readonly option: RadioOption<V> }) => {
  const id = useId()
  const blocked = reasonOf(option.disabledReason)
  const Icon = option.icon
  return (
    <RadixRadioGroup.Item
      value={option.value}
      disabled={blocked}
      aria-labelledby={`${id}-l`}
      aria-describedby={`${id}-d`}
      className={cx(
        // v0's choice cards: the chosen one outlined in violet on a violet wash, a check mark.
        "group/card relative flex w-full items-start gap-3 rounded-xl border border-field-line bg-field py-2.5 pr-8 pl-3 text-left",
        "transition-[border-color,box-shadow,background-color] duration-fast",
        "not-data-disabled:hover:border-strong not-data-disabled:hover:bg-field-hover",
        "data-[state=checked]:border-focus data-[state=checked]:bg-selected data-[state=checked]:ring-1 data-[state=checked]:ring-focus",
        "not-data-disabled:data-[state=checked]:hover:bg-selected",
        // Not dimmed as a whole: the reason it is off must stay readable.
        "data-disabled:cursor-not-allowed data-disabled:border-dashed data-disabled:bg-transparent",
        focusRing,
      )}
    >
      <Check
        aria-hidden
        className="absolute top-2 right-2 hidden size-3.5 text-accent group-data-[state=checked]/card:block"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          id={`${id}-l`}
          className={cx(
            "flex items-center gap-1.5 text-body font-medium",
            blocked ? "text-disabled" : "text-primary",
          )}
        >
          {Icon ? (
            <Icon
              aria-hidden
              className="size-4 shrink-0 text-secondary group-data-[state=checked]/card:text-accent"
            />
          ) : null}
          {option.label}
        </span>
        <span className="flex items-end justify-between gap-2">
          <span
            id={`${id}-d`}
            className={cx("min-w-0 text-small", blocked ? "text-tertiary" : "text-secondary")}
          >
            {option.description}
            {blocked ? (
              <span className="mt-1 flex items-start gap-1 text-secondary">
                <Info aria-hidden className="mt-0.5 size-3 shrink-0" />
                {option.disabledReason}
              </span>
            ) : null}
          </span>
          {option.aside === undefined ? null : <span className="shrink-0">{option.aside}</span>}
        </span>
      </span>
    </RadixRadioGroup.Item>
  )
}
