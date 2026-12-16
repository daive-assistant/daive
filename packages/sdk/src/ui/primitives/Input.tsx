import type { InputHTMLAttributes, ReactNode, Ref } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { Size } from "../types.ts"
import { Spinner } from "./Spinner.tsx"

/**
 * The frame every text field shares, v0's: white (zinc-800 in dark), a 1 px line, radius 8; on
 * focus a violet line and a soft violet halo.
 */
export const FIELD_FRAME = cx(
  "rounded-lg border border-field-line bg-field text-primary outline-hidden",
  "transition-[border-color,box-shadow] duration-fast",
  "hover:border-strong",
  "focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/15",
  "data-invalid:border-danger-line data-invalid:hover:border-danger-dot",
  "data-invalid:focus-within:border-danger-dot data-invalid:focus-within:ring-danger-dot/15",
  "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
)

const SIZES: Readonly<Record<Size, string>> = {
  sm: "h-control-sm gap-1.5 px-2 text-small",
  md: "h-control-md gap-2 px-3 text-body",
  lg: "h-control-lg gap-2 px-3 text-body",
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  readonly size?: Size | undefined
  /** Its value is wrong: a danger line and `aria-invalid` (the message goes in a `Field`). */
  readonly invalid?: boolean | undefined
  /** Before the text: an icon, a prefix. */
  readonly leading?: ReactNode
  /** After the text: a unit, a clear button, a count. */
  readonly trailing?: ReactNode
  /** `reading`: Daive reads its value from somewhere; a spinner and `aria-busy`. */
  readonly state?: "idle" | "reading" | undefined
  readonly ref?: Ref<HTMLInputElement>
}

/** A one-line text field. Give it an `aria-label` when no visible label names it. */
export const Input = ({
  size = "md",
  invalid = false,
  leading,
  trailing,
  state = "idle",
  className,
  ref,
  ...props
}: InputProps) => {
  const t = useT(ComponentsMessages)
  const reading = state === "reading"
  return (
    <div
      className={cx("flex w-full items-center", FIELD_FRAME, SIZES[size], className)}
      data-invalid={invalid ? "" : undefined}
      data-size={size}
    >
      {leading === undefined ? null : (
        <span className="flex shrink-0 items-center text-tertiary [&_svg]:size-4">{leading}</span>
      )}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        aria-busy={reading || undefined}
        className={cx(
          "h-full min-w-0 flex-1 bg-transparent outline-hidden",
          "placeholder:text-tertiary disabled:cursor-not-allowed",
        )}
        {...props}
      />
      {reading ? <Spinner size={14} label={t("reading")} className="text-tertiary" /> : null}
      {trailing === undefined ? null : (
        <span className="flex shrink-0 items-center text-tertiary">{trailing}</span>
      )}
    </div>
  )
}
