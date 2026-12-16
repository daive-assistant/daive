import { type ReactNode, useEffect, useState } from "react"
import type { LucideIcon, Size } from "../types.ts"
import { Button } from "./Button.tsx"

export interface TwoStepButtonProps {
  /** The first look: a quiet button ("Delete", a trash icon). */
  readonly label: ReactNode
  /** The second look, red, within the window: "Delete?". */
  readonly confirmLabel: ReactNode
  readonly icon?: LucideIcon | undefined
  readonly onConfirm: () => void
  /** How long the second click is awaited, in milliseconds (v0: 6 s to delete, 4 s to discard). */
  readonly windowMs?: number | undefined
  readonly size?: Size | undefined
  /** Only the icon, until the first click. */
  readonly iconOnly?: boolean | undefined
  readonly disabledReason?: ReactNode
  readonly pending?: boolean | undefined
  readonly className?: string | undefined
  /** The first look: quiet (the default), or red where the button only deletes. */
  readonly variant?: "ghost" | "danger" | undefined
  /** Told when it starts or stops asking: what asks may say more beside it. */
  readonly onAskingChange?: ((asking: boolean) => void) | undefined
}

/**
 * v0's destructive button for what loses nothing else: the first click turns it red and asks, the
 * second within the window does it; it calms down by itself.
 */
export const TwoStepButton = ({
  label,
  confirmLabel,
  icon,
  onConfirm,
  windowMs = 6000,
  size = "sm",
  iconOnly = false,
  disabledReason,
  pending,
  className,
  variant = "ghost",
  onAskingChange,
}: TwoStepButtonProps) => {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), windowMs)
    return () => clearTimeout(timer)
  }, [asking, windowMs])
  useEffect(() => {
    onAskingChange?.(asking)
  }, [asking, onAskingChange])
  return (
    <Button
      variant={asking ? "danger-solid" : variant}
      size={size}
      icon={icon}
      pending={pending}
      disabledReason={disabledReason}
      className={className}
      aria-label={iconOnly && !asking && typeof label === "string" ? label : undefined}
      onBlur={() => setAsking(false)}
      onClick={() => {
        if (asking) {
          setAsking(false)
          onConfirm()
        } else setAsking(true)
      }}
    >
      {asking ? confirmLabel : iconOnly ? null : label}
    </Button>
  )
}
