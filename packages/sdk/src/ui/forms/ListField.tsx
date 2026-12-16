import { CircleExclamationPoint } from "lucide-react"
import { useId, useRef, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Chip } from "../primitives/Chip.tsx"
import { FIELD_FRAME } from "../primitives/Input.tsx"
import { addItems } from "./listItems.ts"

export interface ListFieldProps {
  readonly value: ReadonlyArray<string>
  readonly onChange: (value: ReadonlyArray<string>) => void
  /** What to type, without an ellipsis: "Add a branch". */
  readonly placeholder?: string | undefined
  /** Why an item is refused, or null: it stays in the field, the reason under it. */
  readonly validate?: ((item: string) => string | null) | undefined
  /** Mono chips: branches, paths, scopes. */
  readonly mono?: boolean | undefined
  readonly invalid?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

/**
 * A list of short values as chips: Enter or a comma adds what is typed, a paste adds
 * each line, Backspace in the empty field removes the last chip, leaving the field keeps it.
 */
export const ListField = ({
  value,
  onChange,
  placeholder,
  validate,
  mono = false,
  invalid = false,
  disabled = false,
  id,
  className,
  ...aria
}: ListFieldProps) => {
  const t = useT(ComponentsMessages)
  const errorId = useId()
  const input = useRef<HTMLInputElement | null>(null)
  const [text, setText] = useState("")
  const [refusal, setRefusal] = useState<string | null>(null)

  const commit = (typed: string) => {
    const { next, refused } = addItems(value, typed, validate)
    if (next.length !== value.length) onChange(next)
    setRefusal(refused?.reason ?? null)
    setText(refused?.item ?? "")
  }

  const describedBy = [aria["aria-describedby"], refusal === null ? null : errorId]
    .filter((part) => part !== null && part !== undefined)
    .join(" ")

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a click on the frame focuses its field. */}
      <div
        data-invalid={invalid || refusal !== null ? "" : undefined}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault()
            input.current?.focus()
          }
        }}
        className={cx(
          "flex min-h-control-md w-full cursor-text flex-wrap items-center gap-1 px-1.5 py-[4px] text-body",
          FIELD_FRAME,
          disabled && "cursor-not-allowed border-subtle bg-sunken hover:border-subtle",
        )}
      >
        {value.map((item) => (
          <Chip
            key={item}
            mono={mono}
            onRemove={disabled ? undefined : () => onChange(value.filter((kept) => kept !== item))}
            removeLabel={t("removeValue", { value: item })}
          >
            {item}
          </Chip>
        ))}
        <input
          ref={input}
          id={id}
          type="text"
          value={text}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={value.length === 0 ? placeholder : undefined}
          aria-label={aria["aria-label"]}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          aria-invalid={invalid || refusal !== null || undefined}
          onChange={(event) => {
            const typed = event.target.value
            if (typed.includes(",")) commit(typed)
            else {
              setText(typed)
              if (refusal !== null) setRefusal(null)
            }
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text")
            if (!/[,\n]/.test(pasted)) return
            event.preventDefault()
            commit(text + pasted)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              // An empty field lets Enter submit the form.
              if (text.trim() === "") return
              event.preventDefault()
              commit(text)
            } else if (event.key === "Backspace" && text === "" && value.length > 0) {
              event.preventDefault()
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => {
            if (text.trim() !== "") commit(text)
          }}
          className={cx(
            "h-6 min-w-[8ch] flex-1 bg-transparent px-1 outline-hidden placeholder:text-tertiary disabled:cursor-not-allowed",
            mono && "font-mono text-mono",
          )}
        />
      </div>
      {refusal === null ? null : (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-small text-danger">
          <CircleExclamationPoint aria-hidden className="mt-px size-3.5 shrink-0" />
          {refusal}
        </p>
      )}
    </div>
  )
}
