import { type FormEvent, type KeyboardEvent, type ReactNode, useRef } from "react"
import { type DescribedPart, useDescribe } from "../context/pagePart.ts"
import { cx } from "../internal/cx.ts"
import { isMac } from "../internal/platform.ts"

export interface FormProps {
  /** Enter in a field, `Mod+S` and `Mod+Enter` anywhere in the form call it. */
  readonly onSubmit: () => void
  /** `form`: at most 640 px; `full`: the container's width. */
  readonly width?: "form" | "full" | undefined
  readonly children: ReactNode
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
}

/**
 * A `<form>` with two keys: `Mod+S` saves and `Mod+Enter` submits, from any field. It
 * says in the page context that it is there: its name and how many fields it holds, never what
 * they hold.
 */
export const Form = ({ onSubmit, width = "form", children, className, ...aria }: FormProps) => {
  const element = useRef<HTMLFormElement>(null)
  const label = aria["aria-label"] ?? null
  const part: DescribedPart = {
    owner: "core",
    kind: "form",
    fields: { label: { value: label, sensitivity: "written" } },
  }
  useDescribe(part, () => ({
    ...part,
    fields: {
      ...part.fields,
      fields: {
        value: element.current?.querySelectorAll("input, textarea, select").length ?? 0,
        sensitivity: "technical",
      },
    },
  }))
  return (
    <form
      ref={element}
      noValidate
      aria-label={aria["aria-label"]}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        onSubmit()
      }}
      onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
        const mod = isMac() ? event.metaKey : event.ctrlKey
        if (mod && (event.key === "s" || event.key === "S" || event.key === "Enter")) {
          // Marked as handled, so that a `FormActionBar` listening on the page does not save twice.
          event.preventDefault()
          onSubmit()
        }
      }}
      className={cx("flex w-full flex-col gap-8", width === "form" && "max-w-[640px]", className)}
    >
      {children}
    </form>
  )
}
