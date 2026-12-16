import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { isMac } from "../internal/platform.ts"
import { ComponentsMessages } from "../messages.ts"
import { keyParts } from "./keys.ts"

const KBD_LOOKS = {
  default: "border border-field-line bg-field font-mono text-[11px] text-secondary",
  tooltip: "bg-tooltip-fg/15 font-mono text-[11px] text-tooltip-fg",
  /** On a primary button: v0's ⌘S in the save button. */
  onPrimary: "bg-primary-fg/20 font-sans text-[10px] text-primary-fg/90",
} as const

export interface KbdProps {
  readonly children: ReactNode
  readonly variant?: keyof typeof KBD_LOOKS
  readonly className?: string
}

/** One key cap. */
export const Kbd = ({ children, variant = "default", className }: KbdProps) => (
  <kbd
    className={cx(
      "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded px-1",
      "leading-none tabular-nums",
      KBD_LOOKS[variant],
      className,
    )}
  >
    {children}
  </kbd>
)

export interface KeyComboProps {
  /** `Mod+Enter`, `Shift+?`, `j`: `Mod` is ⌘ on a Mac and Ctrl elsewhere. */
  readonly keys: string
  readonly variant?: keyof typeof KBD_LOOKS
  readonly className?: string
}

/** A key combination in this platform's glyphs, spelled out for screen readers. */
export const KeyCombo = ({ keys, variant = "default", className }: KeyComboProps) => {
  const t = useT(ComponentsMessages)
  const parts = keyParts(keys, isMac())
  const spoken = parts.map((part) => (part.name === null ? part.glyph : t(part.name))).join(" ")
  return (
    <span
      role="img"
      aria-label={spoken}
      className={cx("inline-flex items-center gap-0.5 align-middle", className)}
    >
      {parts.map((part, index) => (
        <Kbd key={index} variant={variant}>
          {part.glyph}
        </Kbd>
      ))}
    </span>
  )
}
