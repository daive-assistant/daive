import { Search, X } from "lucide-react"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useMergedRefs } from "../internal/useMergedRefs.ts"
import { ComponentsMessages } from "../messages.ts"
import type { Size } from "../types.ts"
import { Input } from "./Input.tsx"
import { KeyCombo } from "./Kbd.tsx"

export interface SearchFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** What it searches, without an ellipsis: "Name, branch, target". */
  readonly placeholder: string
  /** Its name for screen readers, when the placeholder is not enough. */
  readonly "aria-label"?: string | undefined
  /** Waits this long after the last key before calling `onChange` (0: at once). */
  readonly debounceMs?: number | undefined
  /** The page's search: `/` anywhere on the page focuses it (not while typing elsewhere). */
  readonly pageSearch?: boolean | undefined
  /** Trailing, "3 of 12". */
  readonly count?: ReactNode
  readonly size?: Size | undefined
  readonly ref?: Ref<HTMLInputElement>
  readonly className?: string | undefined
}

/** Whether a key typed now belongs to a field, an editor or a dialog rather than to the page. */
export const typingInside = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.closest("input, textarea, select, [role=dialog], [role=combobox]") !== null)
    return true
  return false
}

/**
 * A search field: a `Search` icon, a clear button, Esc clears then leaves. With `pageSearch`, `/`
 * focuses it from anywhere on the page.
 */
export const SearchField = ({
  value,
  onChange,
  placeholder,
  debounceMs = 0,
  pageSearch = false,
  count,
  size = "md",
  className,
  ref,
  ...aria
}: SearchFieldProps) => {
  const t = useT(ComponentsMessages)
  const own = useRef<HTMLInputElement | null>(null)
  const setRefs = useMergedRefs(own, ref)
  const [text, setText] = useState(value)
  const [focused, setFocused] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // A value set from outside (a link, "Clear the filters") replaces what is shown.
  useEffect(() => setText(value), [value])
  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!pageSearch) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      if (typingInside(event.target)) return
      event.preventDefault()
      own.current?.focus()
      own.current?.select()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [pageSearch])

  const change = (next: string, now = false) => {
    setText(next)
    clearTimeout(timer.current)
    if (debounceMs <= 0 || now) onChange(next)
    else timer.current = setTimeout(() => onChange(next), debounceMs)
  }

  return (
    <Input
      ref={setRefs}
      type="search"
      size={size}
      value={text}
      placeholder={placeholder}
      aria-label={aria["aria-label"] ?? placeholder}
      onChange={(event) => change(event.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        if (text !== "") {
          event.preventDefault()
          event.stopPropagation()
          change("", true)
        } else own.current?.blur()
      }}
      leading={<Search aria-hidden />}
      trailing={
        <span className="flex items-center gap-1.5">
          {count === undefined ? null : (
            <span className="text-caption whitespace-nowrap text-tertiary tabular-nums">
              {count}
            </span>
          )}
          {text === "" ? (
            pageSearch && !focused ? (
              <KeyCombo keys="/" />
            ) : null
          ) : (
            <button
              type="button"
              aria-label={t("clearSearch")}
              onClick={() => {
                change("", true)
                own.current?.focus()
              }}
              className={cx(
                "relative -mr-1 inline-flex size-5 items-center justify-center rounded-sm text-tertiary",
                "before:absolute before:-inset-0.5 before:content-['']",
                "hover:bg-hover hover:text-primary",
                focusRing,
              )}
            >
              <X aria-hidden className="size-3.5" />
            </button>
          )}
        </span>
      }
      className={cx("[&_input::-webkit-search-cancel-button]:appearance-none", className)}
    />
  )
}
