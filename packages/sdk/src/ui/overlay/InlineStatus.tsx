import { Check, CircleExclamationPoint } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Spinner } from "../primitives/Spinner.tsx"

export type InlineStatusState = "idle" | "saving" | "saved" | { readonly error: ReactNode }

export interface InlineStatusProps {
  readonly state: InlineStatusState
  readonly className?: string | undefined
}

const SHOWN_MS = 1500

/**
 * What became of a change saved at once, next to the control: "Saving",
 * "Saved" for 1.5 s, or the error, which stays.
 */
export const InlineStatus = ({ state, className }: InlineStatusProps) => {
  const t = useT(ComponentsMessages)
  const [fresh, setFresh] = useState(false)
  useEffect(() => {
    if (state !== "saved") return
    setFresh(true)
    const timer = setTimeout(() => setFresh(false), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [state])
  const content =
    state === "saving" ? (
      <>
        <Spinner size={14} className="text-tertiary" />
        {t("saving")}
      </>
    ) : state === "saved" ? (
      fresh ? (
        <>
          <Check aria-hidden className="size-3.5 text-success-dot" />
          {t("saved")}
        </>
      ) : null
    ) : state === "idle" ? null : (
      <span className="inline-flex items-start gap-1.5 text-danger">
        <CircleExclamationPoint aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{state.error}</span>
      </span>
    )
  return (
    <span
      role="status"
      className={cx(
        "inline-flex min-h-5 items-center gap-1.5 text-small text-secondary",
        "transition-opacity duration-base",
        content === null && "opacity-0",
        className,
      )}
    >
      {content}
    </span>
  )
}
