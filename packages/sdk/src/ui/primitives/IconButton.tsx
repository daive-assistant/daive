import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useId,
} from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import type { LucideIcon, Size } from "../types.ts"
import { type Availability, BUTTON_LOOKS, ICON_SIZES } from "./Button.tsx"
import { Spinner } from "./Spinner.tsx"

/** `xs`: the 22 px square of a tile's header (v0's Multiplex), its icon 14 px. */
type IconButtonSize = Size | "xs"

const SQUARES: Readonly<Record<IconButtonSize, string>> = {
  xs: "size-[22px] rounded-md",
  sm: "size-control-sm rounded-md",
  md: "size-control-md rounded-lg",
  lg: "size-control-lg rounded-lg",
}

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled" | "children">,
    Availability {
  readonly icon: LucideIcon
  /** What it does: its accessible name and its tooltip. */
  readonly label: ReactNode
  readonly variant?: "ghost" | "secondary" | "primary" | undefined
  readonly size?: IconButtonSize | undefined
  readonly shortcut?: string | undefined
  /** A toggle (a panel shown or hidden): `aria-pressed`, drawn as selected when true. */
  readonly pressed?: boolean | undefined
  readonly href?: string | undefined
  readonly target?: AnchorHTMLAttributes<HTMLAnchorElement>["target"]
  /** Keeps the tooltip closed, for a button whose label is visible next to it. */
  readonly tooltip?: boolean | undefined
  readonly ref?: Ref<HTMLButtonElement & HTMLAnchorElement>
}

/** A square button with an icon only: its `label` names it and shows in its tooltip. */
export const IconButton = ({
  icon: Icon,
  label,
  variant = "ghost",
  size = "md",
  shortcut,
  pressed,
  href,
  target,
  tooltip = true,
  pending = false,
  disabled = false,
  disabledReason,
  type = "button",
  className,
  onClick,
  ref,
  ...props
}: IconButtonProps) => {
  const reasonId = useId()
  const hasReason = disabledReason !== undefined && disabledReason !== null && disabledReason !== ""
  const unusable = disabled || hasReason
  const look = cx(
    "inline-flex shrink-0 items-center justify-center select-none",
    "transition-[background-color,border-color,color,opacity] duration-fast",
    "data-disabled:cursor-not-allowed aria-busy:cursor-progress",
    focusRing,
    SQUARES[size],
    BUTTON_LOOKS[variant],
    // v0's open toggle (a section's docs, the bell's panel): violet on a violet wash.
    pressed === true && "bg-selected text-accent",
    className,
  )
  const content = (
    <>
      {pending ? (
        <Spinner size={size === "sm" || size === "xs" ? 14 : 16} />
      ) : (
        <Icon aria-hidden className={size === "xs" ? "size-3.5" : ICON_SIZES[size]} />
      )}
      <span className="sr-only">{label}</span>
      {hasReason ? (
        <span id={reasonId} hidden>
          {disabledReason}
        </span>
      ) : null}
    </>
  )
  const guard = (event: MouseEvent<HTMLButtonElement & HTMLAnchorElement>) => {
    if (unusable || pending) {
      event.preventDefault()
      return
    }
    onClick?.(event)
  }
  const shared = {
    ref,
    className: look,
    "data-variant": variant,
    "data-size": size,
    "data-disabled": unusable ? "" : undefined,
    "aria-disabled": unusable && (hasReason || href !== undefined) ? true : undefined,
    "aria-busy": pending ? true : undefined,
    "aria-pressed": pressed,
    "aria-describedby": hasReason ? reasonId : props["aria-describedby"],
    onClick: guard,
  }
  const element =
    href !== undefined ? (
      <a
        {...(props as AnchorHTMLAttributes<HTMLAnchorElement>)}
        {...shared}
        href={unusable ? undefined : href}
        target={target}
        rel={target === "_blank" ? "noreferrer noopener" : undefined}
        role={unusable ? "link" : undefined}
      >
        {content}
      </a>
    ) : (
      <button {...props} {...shared} type={type} disabled={disabled && !hasReason}>
        {content}
      </button>
    )
  const hint = hasReason ? (
    <span className="flex flex-col">
      <span>{label}</span>
      <span className="opacity-75">{disabledReason}</span>
    </span>
  ) : (
    label
  )
  return tooltip ? (
    <Tooltip content={hint} shortcut={shortcut}>
      {element}
    </Tooltip>
  ) : (
    element
  )
}
