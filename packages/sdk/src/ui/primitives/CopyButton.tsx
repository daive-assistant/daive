import { Check, Copy, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { Size } from "../types.ts"
import { IconButton } from "./IconButton.tsx"

export interface CopyButtonProps {
  /** What goes to the clipboard: a string, or read at the click. */
  readonly value: string | (() => string)
  /** What is copied, "Copy the command" (default: "Copy"). */
  readonly label?: string | undefined
  readonly size?: Size | undefined
  readonly variant?: "ghost" | "secondary" | undefined
  /** "Copied" written beside the check, in green, not only said (a chip's). */
  readonly showSaid?: boolean | undefined
  readonly className?: string | undefined
}

const SHOWN_MS = 1500

/**
 * Copies a value: the icon turns to a check and says "Copied" for 1.5 s, or says the browser
 * refused. The confirmation is in place, never a toast.
 */
export const CopyButton = ({
  value,
  label,
  size = "sm",
  variant = "ghost",
  showSaid = false,
  className,
}: CopyButtonProps) => {
  const t = useT(ComponentsMessages)
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = async () => {
    clearTimeout(timer.current)
    let outcome: "copied" | "failed" = "copied"
    try {
      await navigator.clipboard.writeText(typeof value === "function" ? value() : value)
    } catch {
      outcome = "failed"
    }
    setState(outcome)
    timer.current = setTimeout(
      () => setState("idle"),
      outcome === "failed" ? 2 * SHOWN_MS : SHOWN_MS,
    )
  }

  const said = state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : null
  return (
    <span className={cx("relative inline-flex", className)}>
      <IconButton
        icon={state === "copied" ? Check : state === "failed" ? X : Copy}
        label={said ?? label ?? t("copy")}
        size={size}
        variant={variant}
        onClick={copy}
        className={cx(
          state === "copied" && "text-success-dot hover:text-success-dot",
          state === "failed" && "text-danger-dot hover:text-danger-dot",
        )}
      />
      <span
        role="status"
        className={
          showSaid && said !== null
            ? cx(
                "self-center pr-1 font-sans text-small font-medium whitespace-nowrap",
                state === "copied" ? "text-success" : "text-danger",
              )
            : "sr-only"
        }
      >
        {said}
      </span>
    </span>
  )
}
