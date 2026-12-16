import { X } from "lucide-react"
import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon, Tint, Tone } from "../types.ts"
import { TINT, TINT_RING, TONE_DOT_BG, TONE_PILL } from "./tones.ts"

export interface ChipProps {
  readonly icon?: LucideIcon | undefined
  /** A kind's pastel. */
  readonly tint?: Tint | undefined
  /** A status tone: a soft fill. */
  readonly tone?: Tone | undefined
  /** A small status dot before the text, for a reference whose state matters. */
  readonly dot?: Tone | undefined
  readonly href?: string | undefined
  /** Shows a remove button (multi-value fields). */
  readonly onRemove?: (() => void) | undefined
  /** What the remove button says, "Remove api" (default: "Remove"). */
  readonly removeLabel?: string | undefined
  /** Mono text: references, branches, paths. */
  readonly mono?: boolean | undefined
  /** Full text on hover, when the chip truncates. */
  readonly title?: string | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/** A small token: a reference, a branch, a value picked in a list. 22 px, radius 6, v0's ring. */
export const Chip = ({
  icon: Icon,
  tint,
  tone,
  dot,
  href,
  onRemove,
  removeLabel,
  mono = false,
  title,
  children,
  className,
}: ChipProps) => {
  const t = useT(ComponentsMessages)
  const look = cx(
    "inline-flex h-[22px] max-w-full shrink-0 items-center gap-1 rounded-md px-1.5 align-middle whitespace-nowrap",
    "font-medium ring-1 ring-inset",
    mono ? "font-mono text-mono-sm" : "text-caption",
    tint !== undefined
      ? cx(TINT[tint], TINT_RING[tint])
      : tone !== undefined
        ? TONE_PILL[tone]
        : "bg-neutral-soft text-neutral ring-neutral-line",
    href !== undefined &&
      cx(
        "transition-colors duration-fast hover:text-primary",
        tint === undefined && tone === undefined && "hover:ring-strong",
        focusRing,
      ),
    onRemove !== undefined && "pr-0.5",
    className,
  )
  const inner = (
    <>
      {dot === undefined ? null : (
        <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", TONE_DOT_BG[dot])} />
      )}
      {Icon ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
      <span className="truncate">{children}</span>
    </>
  )
  if (href !== undefined) {
    return (
      <a href={href} title={title} data-chip="" className={look}>
        {inner}
      </a>
    )
  }
  return (
    <span title={title} data-chip="" className={look}>
      {inner}
      {onRemove === undefined ? null : (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? t("remove")}
          className={cx(
            "relative inline-flex size-[18px] items-center justify-center rounded-sm text-tertiary",
            "before:absolute before:-inset-1 before:content-['']",
            "hover:bg-hover hover:text-primary",
            focusRing,
          )}
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  )
}
