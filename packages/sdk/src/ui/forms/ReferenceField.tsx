import { Braces, Search } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { type ReferenceGroup, useReferenceList } from "./ReferenceList.tsx"
import { insertReference, openReference, referenceSegments } from "./references.ts"

export interface ReferenceFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** For screen readers. */
  readonly label: string
  readonly id?: string | undefined
  readonly placeholder?: string | undefined
  readonly multiline?: boolean | undefined
  /** What the field can insert. */
  readonly groups: ReadonlyArray<ReferenceGroup>
  /** Whether a reference leads somewhere: one that does not is underlined in red. */
  readonly known: (path: string) => boolean
  readonly invalid?: boolean | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

/** Where the picker inserts: what it replaces, and what I typed after `{{` when I typed it. */
interface Picking {
  readonly from: number
  readonly to: number
  /** Opened by typing `{{`: what follows it filters the list, and the field keeps the focus. */
  readonly typed: boolean
  readonly query: string
}

/**
 * A text that holds references to values from before (`Review {{ start.mr }}`), v0's template
 * field: its references highlighted, those that lead nowhere underlined in red. Typing `{{`, or
 * the "{ }" button, opens the list of what can be referenced, filtered as I type, and inserts the
 * one I pick at the caret.
 */
export const ReferenceField = ({
  value,
  onChange,
  label,
  id,
  placeholder,
  multiline = false,
  groups,
  known,
  invalid = false,
  "aria-describedby": describedBy,
  className,
}: ReferenceFieldProps) => {
  const t = useT(ComponentsMessages)
  const segments = useMemo(() => referenceSegments(value, known), [value, known])
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [picking, setPicking] = useState<Picking | null>(null)
  // The `{{` I closed the list on: it opens again on another one only.
  const [dismissed, setDismissed] = useState<number | null>(null)
  const caret = useRef<number | null>(null)
  useEffect(() => {
    const at = caret.current
    if (at === null || field.current === null) return
    caret.current = null
    field.current.focus()
    field.current.setSelectionRange(at, at)
  })
  const close = () => setPicking(null)
  useEffect(() => {
    if (picking === null) return
    const onPointer = (event: PointerEvent) => {
      if (root.current !== null && !root.current.contains(event.target as Node)) setPicking(null)
    }
    document.addEventListener("pointerdown", onPointer, true)
    return () => document.removeEventListener("pointerdown", onPointer, true)
  }, [picking])

  const follow = (textarea: HTMLTextAreaElement) => {
    const typing = openReference(textarea.value, textarea.selectionStart)
    if (typing === null) setDismissed(null)
    if (typing === null || typing.from === dismissed) {
      if (picking?.typed === true) close()
      return
    }
    setPicking({ from: typing.from, to: textarea.selectionStart, typed: true, query: typing.query })
  }
  const toggle = () => {
    if (picking !== null) return close()
    const textarea = field.current
    const used =
      textarea !== null && (document.activeElement === textarea || textarea.selectionEnd > 0)
    setPicking({
      from: used ? textarea.selectionStart : value.length,
      to: used ? textarea.selectionEnd : value.length,
      typed: false,
      query: "",
    })
  }
  const insert = (path: string) => {
    if (picking === null) return
    const inserted = insertReference(value, picking.from, picking.to, path)
    caret.current = inserted.caret
    close()
    onChange(inserted.text)
  }

  const choices = useReferenceList({
    groups,
    query: picking?.query ?? null,
    onPick: insert,
    onLeave: () => {
      if (picking?.typed === true) setDismissed(picking.from)
      close()
      field.current?.focus()
    },
  })

  return (
    <div ref={root} className={cx("relative", className)}>
      <div
        className={cx(
          "relative grid rounded-lg border bg-field text-body transition focus-within:ring-4",
          invalid
            ? "border-danger-line focus-within:ring-danger/10"
            : "border-field-line focus-within:border-accent focus-within:ring-focus/15",
        )}
      >
        <div
          aria-hidden="true"
          className={cx(
            "pointer-events-none col-start-1 row-start-1 py-1.5 pr-8 pl-2.5 break-words whitespace-pre-wrap text-primary [overflow-wrap:anywhere]",
            multiline && "min-h-[4.25rem]",
          )}
        >
          {segments.map((segment, at) =>
            "path" in segment ? (
              <span
                key={at}
                title={segment.known ? undefined : t("refsUnknown")}
                className={cx(
                  "rounded-sm",
                  segment.known
                    ? "bg-accent-soft text-accent"
                    : "bg-danger-soft text-danger underline decoration-wavy underline-offset-4",
                )}
              >
                {segment.text}
              </span>
            ) : (
              <span key={at}>{segment.text}</span>
            ),
          )}
          {value.endsWith("\n") && " "}
        </div>
        <textarea
          ref={field}
          id={id}
          value={value}
          rows={1}
          aria-label={label}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          {...(picking?.typed === true
            ? {
                role: "combobox",
                "aria-expanded": true,
                ...choices.owns,
              }
            : {})}
          onChange={(event) => {
            const next = event.target.value
            onChange(multiline ? next : next.replace(/\r?\n/g, " "))
            follow(event.target)
          }}
          onSelect={(event) => follow(event.currentTarget)}
          onKeyDown={(event) => {
            if (picking?.typed === true && choices.onKey(event)) return
            if (event.key === "Enter" && !multiline) event.preventDefault()
          }}
          className="col-start-1 row-start-1 resize-none overflow-hidden bg-transparent py-1.5 pr-8 pl-2.5 break-words whitespace-pre-wrap text-transparent caret-accent outline-none [overflow-wrap:anywhere] selection:bg-accent/25 placeholder:text-tertiary"
        />
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
          aria-label={t("refsInsert")}
          aria-expanded={picking !== null}
          title={t("refsHint")}
          className={cx(
            "absolute top-1 right-1 flex size-6 items-center justify-center rounded-md transition",
            picking !== null
              ? "bg-accent-soft text-accent"
              : "text-tertiary hover:bg-hover hover:text-accent",
          )}
        >
          <Braces className="size-3.5" aria-hidden />
        </button>
      </div>
      {picking !== null && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-80 flex-col overflow-hidden rounded-xl border border-default bg-overlay shadow-lg">
          {!picking.typed && (
            <div className="border-b border-subtle p-2">
              <label className="flex items-center gap-2 rounded-lg bg-field px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-accent-soft">
                <Search className="size-3.5 shrink-0 text-tertiary" aria-hidden />
                <input
                  // biome-ignore lint/a11y/noAutofocus: the list was just opened to search it
                  autoFocus
                  value={picking.query}
                  onChange={(event) => setPicking({ ...picking, query: event.target.value })}
                  onKeyDown={choices.onKey}
                  placeholder={t("refsSearch")}
                  aria-label={t("refsSearch")}
                  role="combobox"
                  aria-expanded
                  {...choices.owns}
                  className="w-full bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
                />
              </label>
            </div>
          )}
          {choices.list}
        </div>
      )}
    </div>
  )
}
