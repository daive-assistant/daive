import { ArrowRight } from "lucide-react"
import { type FormEvent, useId, useState } from "react"
import { cx } from "../internal/cx.ts"
import type { LucideIcon } from "../types.ts"
import { Button } from "./Button.tsx"

export interface OpenFieldProps {
  /** Its name for screen readers: "Reference or link". */
  readonly label: string
  readonly placeholder: string
  readonly icon?: LucideIcon | undefined
  /** "Open". */
  readonly submitLabel: string
  /**
   * Opens what was typed, or says why it cannot: the sentence shows under the field, over what
   * follows (the page does not move), the text stays. On success the field empties.
   */
  readonly onSubmit: (text: string) => string | null
  readonly className?: string | undefined
}

/**
 * Opens something by its reference in one step, v0's: a field with its icon and "Open →",
 * disabled while empty; a reference it cannot read is said in red under it, in a bubble over the
 * page rather than in its flow, the text kept.
 */
export const OpenField = ({
  label,
  placeholder,
  icon: Icon,
  submitLabel,
  onSubmit,
  className,
}: OpenFieldProps) => {
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const said = onSubmit(text.trim())
    setError(said)
    if (said === null) setText("")
  }
  return (
    <form onSubmit={submit} noValidate className={cx("relative flex flex-col gap-1", className)}>
      <div className="flex items-center gap-2">
        <label
          className={cx(
            "flex h-control-md w-64 min-w-0 items-center gap-2 rounded-lg bg-field px-2.5 ring-1 ring-inset",
            error === null ? "ring-field-line focus-within:ring-focus" : "ring-danger-line",
          )}
        >
          {Icon === undefined ? null : (
            <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          )}
          <input
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
            aria-label={label}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : errorId}
            placeholder={placeholder}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-mono text-small text-primary outline-hidden placeholder:font-sans placeholder:text-tertiary"
          />
        </label>
        <Button
          type="submit"
          variant="secondary"
          iconEnd={ArrowRight}
          disabled={text.trim() === ""}
        >
          {submitLabel}
        </Button>
      </div>
      {error === null ? null : (
        <p
          id={errorId}
          role="alert"
          className="absolute top-full left-0 z-30 mt-1 max-w-full rounded-md bg-raised px-2.5 py-1.5 text-small text-danger shadow-md ring-1 ring-danger-line"
        >
          {error}
        </p>
      )}
    </form>
  )
}
