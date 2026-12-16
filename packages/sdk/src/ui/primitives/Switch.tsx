import { Switch as RadixSwitch } from "radix-ui"
import { type ReactNode, useId } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { Spinner } from "./Spinner.tsx"

export interface SwitchProps {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  /** What it turns on; always given, hidden with `labelHidden` when the row already says it. */
  readonly label: ReactNode
  readonly labelHidden?: boolean | undefined
  readonly description?: ReactNode
  /** The change is being saved: a spinner in the knob, `aria-busy`, further clicks ignored. */
  readonly pending?: boolean | undefined
  readonly disabledReason?: ReactNode
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly className?: string | undefined
}

/** On or off, applied at once. 32 × 18, a 14 px knob. */
export const Switch = ({
  checked,
  onChange,
  label,
  labelHidden = false,
  description,
  pending = false,
  disabledReason,
  disabled = false,
  id,
  className,
}: SwitchProps) => {
  const ownId = useId()
  const switchId = id ?? ownId
  const descriptionId = `${switchId}-description`
  const hasReason = disabledReason !== undefined && disabledReason !== null && disabledReason !== ""
  const unusable = disabled || hasReason
  const described = description !== undefined || hasReason
  return (
    <div className={cx("flex items-start gap-2.5", className)}>
      <RadixSwitch.Root
        id={switchId}
        checked={checked}
        onCheckedChange={(next) => {
          if (!unusable && !pending) onChange(next)
        }}
        disabled={disabled && !hasReason}
        aria-disabled={hasReason || undefined}
        aria-busy={pending || undefined}
        aria-describedby={described ? descriptionId : undefined}
        data-disabled={unusable ? "" : undefined}
        className={cx(
          "group relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5",
          "bg-field-line transition-colors duration-fast",
          "before:absolute before:-inset-1 before:content-['']",
          "data-[state=checked]:bg-primary",
          "data-disabled:cursor-not-allowed data-disabled:opacity-50",
          focusRing,
        )}
      >
        <RadixSwitch.Thumb
          className={cx(
            "flex size-4 items-center justify-center rounded-full bg-primary-fg shadow-sm ring-1 ring-strong/40",
            "transition-transform duration-fast ease-out data-[state=checked]:translate-x-4",
          )}
        >
          {pending ? <Spinner size={14} className="size-2.5 text-secondary" /> : null}
        </RadixSwitch.Thumb>
      </RadixSwitch.Root>
      <span className={cx("flex min-w-0 flex-col", labelHidden && !described && "sr-only")}>
        <label
          htmlFor={switchId}
          className={cx(
            "text-body",
            labelHidden && "sr-only",
            unusable ? "cursor-not-allowed text-disabled" : "cursor-pointer text-primary",
          )}
        >
          {label}
        </label>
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
