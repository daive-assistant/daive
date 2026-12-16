import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import type { LucideIcon, Tone } from "../types.ts"
import { TONE_DOT_BG, TONE_PILL, TONE_SOLID } from "./tones.ts"

const ACCENT = {
  soft: "bg-working-soft text-accent ring-1 ring-working-line ring-inset",
  solid: "bg-accent text-accent-fg",
  outline: "text-accent ring-1 ring-working-line ring-inset",
} as const

/** v0's outline: the tone's line as an inset ring, no fill. */
const OUTLINE: Readonly<Record<Tone, string>> = {
  neutral: "text-neutral ring-1 ring-neutral-line ring-inset",
  working: "text-working ring-1 ring-working-line ring-inset",
  waiting: "text-waiting ring-1 ring-waiting-line ring-inset",
  warning: "text-warning ring-1 ring-warning-line ring-inset",
  success: "text-success ring-1 ring-success-line ring-inset",
  danger: "text-danger ring-1 ring-danger-line ring-inset",
  info: "text-info ring-1 ring-info-line ring-inset",
}

export interface BadgeProps {
  /** `accent` is violet: "New", what calls for me. */
  readonly tone?: Tone | "accent" | undefined
  readonly variant?: "soft" | "solid" | "outline" | undefined
  readonly icon?: LucideIcon | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/**
 * A short label on a pill, v0's: 11 px, radius 6, the tone's soft fill and an inset ring of its
 * line; never a sentence.
 */
export const Badge = ({
  tone = "neutral",
  variant = "soft",
  icon: Icon,
  children,
  className,
}: BadgeProps) => (
  <span
    data-tone={tone}
    className={cx(
      "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-md px-1.5",
      "text-caption font-medium whitespace-nowrap tabular-nums",
      tone === "accent"
        ? ACCENT[variant]
        : variant === "solid"
          ? TONE_SOLID[tone]
          : variant === "outline"
            ? OUTLINE[tone]
            : cx("ring-1 ring-inset", TONE_PILL[tone]),
      className,
    )}
  >
    {Icon ? <Icon aria-hidden className="size-3 shrink-0" /> : null}
    <span className="truncate">{children}</span>
  </span>
)

const PILL =
  "h-5 min-w-5 rounded-md bg-neutral-soft px-1.5 text-caption font-medium text-neutral ring-1 ring-neutral-line ring-inset"

/** v0's grey pill: a section's count, a tab's, a filter's. */
export const Pill = ({
  children,
  className,
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
}) => (
  <span
    className={cx(
      "inline-flex shrink-0 items-center justify-center leading-4 tabular-nums",
      PILL,
      className,
    )}
  >
    {children}
  </span>
)

/**
 * v0's counts: `neutral` the grey pill of a section's count, `muted` a navigation item's grey
 * number, the others its solid unseen badges (violet what changed, amber what waits for me, red
 * the bell's unread).
 */
const COUNT_TONES = {
  neutral: PILL,
  muted: "text-small text-tertiary",
  waiting: "h-4 min-w-4 rounded-full bg-waiting-dot px-1 text-[10px] font-semibold text-on-waiting",
  accent: "h-4 min-w-4 rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-fg",
  danger: "h-4 min-w-4 rounded-full bg-danger-dot px-1 text-[10px] font-semibold text-on-danger",
} as const

export interface CountBadgeProps {
  readonly count: number
  readonly tone?: keyof typeof COUNT_TONES | undefined
  /** Above it shows `99+`. */
  readonly max?: number | undefined
  /** What the count means, for screen readers: "3 things are waiting for me". */
  readonly label: string
  readonly className?: string | undefined
}

/** A number on a pill: a section's count, or a solid badge of what is new or waits. */
export const CountBadge = ({
  count,
  tone = "neutral",
  max = 99,
  label,
  className,
}: CountBadgeProps) => (
  <span
    className={cx(
      "inline-flex shrink-0 items-center justify-center leading-4 tabular-nums",
      COUNT_TONES[tone],
      className,
    )}
  >
    <span aria-hidden>{count > max ? `${max}+` : count}</span>
    <span className="sr-only">{label}</span>
  </span>
)

export interface StatusDotProps {
  readonly tone: Tone
  /** Something is going on: a soft pulse (none under reduced motion). */
  readonly pulse?: boolean | undefined
  /** What the dot says, for screen readers. */
  readonly label: string
  readonly size?: 6 | 8 | undefined
  readonly className?: string | undefined
}

/** A colored dot; always with words somewhere, for screen readers at least. */
export const StatusDot = ({ tone, pulse = false, label, size = 8, className }: StatusDotProps) => (
  <span role="img" aria-label={label} className={cx("relative inline-flex shrink-0", className)}>
    {pulse ? (
      <span
        aria-hidden
        className={cx(
          "absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping",
          TONE_DOT_BG[tone],
        )}
      />
    ) : null}
    <span
      aria-hidden
      className={cx("relative rounded-full", size === 6 ? "size-1.5" : "size-2", TONE_DOT_BG[tone])}
    />
  </span>
)
