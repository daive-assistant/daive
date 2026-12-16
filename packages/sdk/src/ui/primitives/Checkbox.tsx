import { Check, Minus } from "lucide-react"
import { Checkbox as RadixCheckbox } from "radix-ui"
import { type ReactNode, useId } from "react"
import { cx, focusRing } from "../internal/cx.ts"

export interface CheckboxProps {
  readonly checked: boolean | "indeterminate"
  readonly onChange: (checked: boolean) => void
  readonly label?: ReactNode
  readonly description?: ReactNode
  /** Cannot be changed, and why: shown under the label, focusable, `aria-disabled`. */
  readonly disabledReason?: ReactNode
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  /** Without a visible label. */
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
}

/** A box to tick. Checked is the primary fill (ink in light, lime in dark). */
export const Checkbox = ({
  checked,
  onChange,
  label,
  description,
  disabledReason,
  disabled = false,
  id,
  className,
  ...aria
}: CheckboxProps) => {
  const ownId = useId()
  const boxId = id ?? ownId
  const descriptionId = `${boxId}-description`
  const hasReason = disabledReason !== undefined && disabledReason !== null && disabledReason !== ""
  const unusable = disabled || hasReason
  const described = description !== undefined || hasReason
  const box = (
    <RadixCheckbox.Root
      id={boxId}
      checked={checked}
      onCheckedChange={(next) => {
        if (!unusable) onChange(next === true)
      }}
      disabled={disabled && !hasReason}
      aria-disabled={hasReason || undefined}
      aria-label={aria["aria-label"]}
      aria-describedby={described ? descriptionId : undefined}
      data-disabled={unusable ? "" : undefined}
      className={cx(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded",
        "border border-control bg-field text-primary-fg shadow-xs transition-colors duration-instant",
        "before:absolute before:-inset-1 before:content-['']",
        "not-data-disabled:hover:border-strong",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        "data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary",
        "data-disabled:cursor-not-allowed data-disabled:border-default data-disabled:bg-sunken",
        "data-disabled:data-[state=checked]:bg-strong data-disabled:data-[state=checked]:border-strong",
        focusRing,
      )}
    >
      <RadixCheckbox.Indicator className="flex items-center justify-center">
        {checked === "indeterminate" ? (
          <Minus aria-hidden className="size-3 [stroke-width:2.5]" />
        ) : (
          <Check aria-hidden className="size-3 [stroke-width:2.5]" />
        )}
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  )
  if (label === undefined && !described) return box
  return (
    <div className={cx("flex items-start gap-2.5", className)}>
      <span className="flex h-5 items-center">{box}</span>
      <span className="flex min-w-0 flex-col">
        {label === undefined ? null : (
          <label
            htmlFor={boxId}
            className={cx(
              "text-body",
              unusable ? "cursor-not-allowed text-disabled" : "cursor-pointer text-primary",
            )}
          >
            {label}
          </label>
        )}
        {described ? (
          <span id={descriptionId} className="text-small text-secondary">
            {description}
            {description !== undefined && hasReason ? " " : null}
            {hasReason ? <span className="text-tertiary">{disabledReason}</span> : null}
          </span>
        ) : null}
      </span>
    </div>
  )
}
