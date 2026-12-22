import { Check, RefreshCw, TriangleExclamationPoint } from "lucide-react"
import { type ReactNode, useEffect, useId, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import { Button } from "../primitives/Button.tsx"
import { DaiveLoader } from "../primitives/DaiveLoader.ts"
import type { LucideIcon } from "../types.ts"

/** The tints of a group label: v0's Tower groups (answer orange, fix red, review violet). */
const GROUP_TONES = {
  plain: "text-caption tracking-wider text-tertiary",
  waiting: "text-small tracking-wide text-waiting",
  danger: "text-small tracking-wide text-danger",
  accent: "text-small tracking-wide text-accent",
  neutral: "text-small tracking-wide text-secondary",
} as const

export interface GroupLabelProps {
  readonly children: ReactNode
  /** `plain`: v0's 11 px grey label; the others its tinted board groups, 12 px. */
  readonly tone?: keyof typeof GROUP_TONES | undefined
  /** A count beside it, grey. */
  readonly count?: number | undefined
  /** What the group holds, in a tooltip. */
  readonly hint?: ReactNode
  /** An icon before the words (a plugin's). */
  readonly icon?: LucideIcon | undefined
  /** `h3` by default; `div` where no heading belongs (a menu, a popover). */
  readonly as?: "h2" | "h3" | "h4" | "div" | undefined
  readonly id?: string | undefined
  readonly className?: string | undefined
}

/**
 * v0's group label: uppercase, semibold, grey (settings groups, day groups, the docs' sections),
 * or tinted with its count ("TO ANSWER 1").
 */
export const GroupLabel = ({
  children,
  tone = "plain",
  count,
  hint,
  icon: Icon,
  as: Tag = "h3",
  id,
  className,
}: GroupLabelProps) => {
  // The tooltip hangs on the words, not on the full-width line they sit in.
  const words = (
    <span
      className={cx("inline-flex min-w-0 items-center gap-2", hint !== undefined && "cursor-help")}
    >
      {Icon === undefined ? null : <Icon aria-hidden className="size-3.5 shrink-0" />}
      <span className="truncate">{children}</span>
      {count === undefined ? null : (
        <span className="text-small font-semibold text-tertiary tabular-nums normal-case">
          {count}
        </span>
      )}
    </span>
  )
  return (
    <Tag
      id={id}
      className={cx(
        "flex min-w-0 items-center font-semibold uppercase",
        GROUP_TONES[tone],
        className,
      )}
    >
      {hint === undefined ? (
        words
      ) : (
        <Tooltip content={hint} align="start">
          {words}
        </Tooltip>
      )}
    </Tag>
  )
}

export interface InlineNoticeProps {
  readonly children: ReactNode
  /** A small link button after the sentence ("Retry"). */
  readonly action?: { readonly label: ReactNode; readonly onClick: () => void } | undefined
  /** `warning` (amber) by default; `waiting` (orange) for what waits for me. */
  readonly tone?: "warning" | "waiting" | "danger" | undefined
  readonly icon?: LucideIcon | undefined
  readonly className?: string | undefined
}

/**
 * v0's calm warning: one line of 12 px in the warning tone with its triangle, not a banner. A
 * kept reading, a failing source, what a list may miss.
 */
export const InlineNotice = ({
  children,
  action,
  tone = "warning",
  icon: Icon = TriangleExclamationPoint,
  className,
}: InlineNoticeProps) => (
  <p
    className={cx(
      "flex min-w-0 items-start gap-2 text-small",
      tone === "danger" ? "text-danger" : tone === "waiting" ? "text-waiting" : "text-warning",
      className,
    )}
  >
    <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
    <span className="min-w-0">
      {children}
      {action === undefined ? null : (
        <>
          {" "}
          <button
            type="button"
            onClick={action.onClick}
            className="rounded-sm font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-focus"
          >
            {action.label}
          </button>
        </>
      )}
    </span>
  </p>
)

/**
 * v0's "Unread": a violet chip with its dot, for a thing that changed since I last opened it.
 * Its word says it; `hint` says why in a tooltip.
 */
export const UnreadChip = ({
  label,
  hint,
}: {
  readonly label: string
  readonly hint?: ReactNode
}) => {
  const chip = (
    <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-md bg-selected px-1.5 text-caption font-medium text-accent ring-1 ring-working-line ring-inset">
      <span aria-hidden className="size-1.5 rounded-full bg-accent" />
      {label}
    </span>
  )
  return hint === undefined ? chip : <Tooltip content={hint}>{chip}</Tooltip>
}

/** v0's "Refresh": a secondary button whose arrows turn while it reads, disabled meanwhile. */
export const RefreshButton = ({
  onClick,
  refreshing = false,
  label,
  size = "md",
}: {
  readonly onClick: () => void
  readonly refreshing?: boolean | undefined
  readonly label?: ReactNode
  readonly size?: "sm" | "md" | undefined
}) => {
  const t = useT(ComponentsMessages)
  const Icon = refreshing ? DaiveLoader : RefreshCw
  return (
    <Button
      variant="secondary"
      size={size}
      onClick={onClick}
      disabled={refreshing}
      aria-busy={refreshing || undefined}
    >
      <span className="flex items-center gap-1.5">
        <Icon
          aria-hidden
          className={cx("size-3.5 shrink-0", refreshing && "motion-safe:animate-rock")}
        />
        {label ?? t("refresh")}
      </span>
    </Button>
  )
}

export interface PreferenceRowProps {
  readonly title: ReactNode
  readonly description?: ReactNode
  /** Under the description: a support note, a warning. */
  readonly note?: ReactNode
  /** On the right: a switch, a segmented control, a select. */
  readonly control?: ReactNode
  /** `below`: the control under the text, full width (inputs). */
  readonly layout?: "side" | "below" | undefined
  /** The control's label points here. */
  readonly labelId?: string | undefined
  readonly className?: string | undefined
}

/**
 * v0's preference row: its title and one line of help on the left, the control on the right; in
 * a divided card (`PreferenceCard`).
 */
export const PreferenceRow = ({
  title,
  description,
  note,
  control,
  layout = "side",
  labelId,
  className,
}: PreferenceRowProps) => {
  const fallback = useId()
  const id = labelId ?? fallback
  return (
    <div
      className={cx(
        "flex px-4 py-3.5",
        layout === "side"
          ? "flex-wrap items-center justify-between gap-x-8 gap-y-3"
          : "flex-col gap-3",
        className,
      )}
    >
      <div className="min-w-0 flex-1 basis-64">
        <p id={id} className="text-body font-medium text-primary">
          {title}
        </p>
        {description === undefined ? null : (
          <div className="mt-0.5 text-body text-secondary">{description}</div>
        )}
        {note === undefined ? null : <div className="mt-1.5 text-small">{note}</div>}
      </div>
      {control === undefined ? null : (
        <div className={cx("flex items-center gap-3", layout === "side" ? "shrink-0" : "w-full")}>
          {control}
        </div>
      )}
    </div>
  )
}

/** v0's divided card of preference rows. */
export const PreferenceCard = ({
  children,
  className,
  "aria-labelledby": labelledBy,
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
  readonly "aria-labelledby"?: string | undefined
}) => {
  const look = cx(
    "divide-y divide-subtle rounded-xl border border-default bg-raised shadow-xs",
    className,
  )
  return labelledBy === undefined ? (
    <div className={look}>{children}</div>
  ) : (
    // biome-ignore lint/a11y/useSemanticElements: a group of settings, not a form's fieldset.
    <div role="group" aria-labelledby={labelledBy} className={look}>
      {children}
    </div>
  )
}

/**
 * "Saved" beside a control for two seconds after a change was saved (v0's inline check),
 * so that a saved preference never floats on its own line.
 */
export const SavedMark = ({
  at,
  label,
}: {
  readonly at: number | null
  readonly label: string
}) => {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (at === null) return
    setShown(true)
    const timer = setTimeout(() => setShown(false), 2000)
    return () => clearTimeout(timer)
  }, [at])
  return (
    <span
      role="status"
      className={cx(
        "inline-flex items-center gap-1 text-small text-success transition-opacity duration-base",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      {shown ? (
        <>
          <Check aria-hidden className="size-3.5" />
          {label}
        </>
      ) : null}
    </span>
  )
}
