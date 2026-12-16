import { CalendarDays, X } from "lucide-react"
import type { InputHTMLAttributes, Ref } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { Size } from "../types.ts"
import { Input } from "./Input.tsx"

export interface DateFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "value" | "onChange" | "type"> {
  /** A calendar day, `YYYY-MM-DD`, or `null` for none. */
  readonly value: string | null
  readonly onChange: (value: string | null) => void
  readonly size?: Size | undefined
  readonly invalid?: boolean | undefined
  /** Offers "None" to take the date away; on by default. */
  readonly clearable?: boolean | undefined
  readonly ref?: Ref<HTMLInputElement>
}

/**
 * A calendar day, with no time: the browser's own date picker in the frame of every field, and
 * "None" to take it away. Give it an `aria-label` when no visible label names it.
 */
export const DateField = ({
  value,
  onChange,
  size = "md",
  invalid,
  clearable = true,
  disabled,
  className,
  ...props
}: DateFieldProps) => {
  const t = useT(ComponentsMessages)
  return (
    <Input
      {...props}
      type="date"
      size={size}
      invalid={invalid}
      disabled={disabled}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
      className={cx(
        "[&_input]:tabular-nums [&_input::-webkit-calendar-picker-indicator]:opacity-60",
        className,
      )}
      leading={<CalendarDays aria-hidden />}
      trailing={
        clearable && value !== null && disabled !== true ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={t("noDateLabel")}
            className={cx(
              "inline-flex items-center gap-1 rounded-md px-1 text-small text-secondary hover:bg-hover hover:text-primary",
              focusRing,
            )}
          >
            <X aria-hidden className="size-3.5" />
            {t("noDate")}
          </button>
        ) : undefined
      }
    />
  )
}
