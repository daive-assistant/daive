import { CircleCheck, Hand, Info, TriangleExclamationPoint, X } from "lucide-react"
import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { DaiveLoader } from "../primitives/DaiveLoader.ts"
import { IconButton } from "../primitives/IconButton.tsx"
import { TONE_DOT_TEXT, TONE_LINE, TONE_SOFT } from "../primitives/tones.ts"
import type { LucideIcon, Tone } from "../types.ts"

const ICONS: Readonly<Record<Tone, LucideIcon>> = {
  info: Info,
  neutral: Info,
  working: DaiveLoader,
  waiting: Hand,
  warning: TriangleExclamationPoint,
  success: CircleCheck,
  danger: TriangleExclamationPoint,
}

export interface BannerProps {
  /** `info` is a note in sky, with the Info icon. */
  readonly tone: Tone
  readonly icon?: LucideIcon | undefined
  /** The sentence: what happened, then what to do. */
  readonly children: ReactNode
  /** Buttons on the right (`size="sm"`), under the sentence when the banner is narrow. */
  readonly actions?: ReactNode
  readonly onDismiss?: (() => void) | undefined
  /** `inline` sits in the flow with a radius; `page` spans the content width (12 × 16). */
  readonly variant?: "inline" | "page" | undefined
  readonly className?: string | undefined
}

/** A message about this place: a refused read, a reconnection, a limit reached. */
export const Banner = ({
  tone,
  icon,
  children,
  actions,
  onDismiss,
  variant = "inline",
  className,
}: BannerProps) => {
  const t = useT(ComponentsMessages)
  const Icon = icon ?? ICONS[tone]
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      data-tone={tone}
      className={cx(
        "flex items-start gap-2.5 border text-body",
        TONE_SOFT[tone],
        TONE_LINE[tone],
        variant === "page" ? "border-x-0 px-4 py-3" : "rounded-xl px-3.5 py-2.5",
        className,
      )}
    >
      <Icon
        aria-hidden
        className={cx(
          "mt-0.5 size-4 shrink-0",
          TONE_DOT_TEXT[tone],
          tone === "working" && "animate-rock",
        )}
      />
      {actions === undefined ? (
        <div className="min-w-0 flex-1 py-px">{children}</div>
      ) : (
        // Too narrow for the sentence beside them, the buttons go under it, on the right.
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2.5 gap-y-2">
          <div className="min-w-48 flex-1 py-px">{children}</div>
          <div className="-my-1 ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        </div>
      )}
      {onDismiss === undefined ? null : (
        <IconButton
          icon={X}
          label={t("dismiss")}
          size="sm"
          onClick={onDismiss}
          className="-my-1 -mr-1.5 text-current hover:text-current"
        />
      )}
    </div>
  )
}
