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
import { buttonColorLook } from "./buttonColors.ts"
import { KeyCombo } from "./Kbd.tsx"
import { Spinner } from "./Spinner.tsx"

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "danger-solid"
  | "success-solid"
  | "link"

/**
 * Each look, v0's: primary violet, secondary white and bordered (zinc-800 in dark), ghost bare.
 * Hover and press apply only while usable (`not-data-disabled`), so a disabled button with a
 * reason stays still under the pointer; a disabled one fades to half, as in v0.
 */
export const BUTTON_LOOKS: Readonly<Record<ButtonVariant, string>> = {
  primary: cx(
    "bg-primary text-primary-fg shadow-xs",
    "not-data-disabled:hover:bg-primary-hover not-data-disabled:active:bg-primary-pressed",
    "data-disabled:opacity-50",
  ),
  secondary: cx(
    "border border-field-line bg-field text-primary shadow-xs",
    "not-data-disabled:hover:bg-field-hover",
    "data-disabled:opacity-50",
  ),
  ghost: cx(
    "text-secondary",
    "not-data-disabled:hover:bg-hover not-data-disabled:hover:text-primary",
    "not-data-disabled:active:bg-hover data-disabled:opacity-50",
  ),
  danger: cx(
    "border border-field-line bg-field text-danger shadow-xs",
    "not-data-disabled:hover:border-danger-line not-data-disabled:hover:bg-danger-soft",
    "data-disabled:opacity-50",
  ),
  "danger-solid": cx(
    "bg-danger-dot text-on-danger shadow-xs",
    "not-data-disabled:hover:bg-danger",
    "data-disabled:opacity-50",
  ),
  /** v0's emerald "Allow": what lets Claude go on. */
  "success-solid": cx(
    "bg-success-solid text-on-success shadow-xs",
    "not-data-disabled:hover:bg-success-solid-hover",
    "data-disabled:opacity-50",
  ),
  link: cx(
    "font-medium text-link underline decoration-link-line decoration-1 underline-offset-2",
    "not-data-disabled:hover:decoration-link-line-hover data-disabled:opacity-50",
  ),
}

/** v0's sizes: 28 px and 12 px text, 32 px and 14 px (the default), 40 px. */
const SIZES: Readonly<Record<Size, string>> = {
  sm: "h-control-sm gap-1.5 rounded-md px-2.5 text-small",
  md: "h-control-md gap-2 rounded-lg px-3 text-body",
  lg: "h-control-lg gap-2 rounded-lg px-4 text-body",
}

export const ICON_SIZES: Readonly<Record<Size, string>> = {
  sm: "size-3.5",
  md: "size-4",
  lg: "size-4",
}

/** What makes a button usable or not, shared with `IconButton`. */
export interface Availability {
  /** Cannot be used, and nothing says why: prefer `disabledReason`. */
  readonly disabled?: boolean | undefined
  /**
   * Cannot be used, and why: the button stays focusable, `aria-disabled`, and says the reason in a
   * tooltip and to screen readers (`aria-describedby`).
   */
  readonly disabledReason?: ReactNode
  /** Working: a spinner replaces the icon, `aria-busy`, clicks are ignored. */
  readonly pending?: boolean | undefined
}

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled">,
    Availability {
  readonly variant?: ButtonVariant | undefined
  /**
   * `primary` in another color of the theme (`BUTTON_COLORS`: `sky`, `emerald`…), an action's
   * next-step button's (`ButtonLook.color`); violet for one it does not know. Other looks ignore it.
   */
  readonly fill?: string | null | undefined
  readonly size?: Size | undefined
  /** Leading icon. */
  readonly icon?: LucideIcon | undefined
  readonly iconEnd?: LucideIcon | undefined
  /** A key combination shown in the tooltip (`Mod+Enter`); the page binds it. */
  readonly shortcut?: string | undefined
  /** Shows `shortcut` in the button, after its label (v0's "Save ⌘S"). */
  readonly showShortcut?: boolean | undefined
  /** Renders a link (`<a href>`) with the same look. */
  readonly href?: string | undefined
  readonly target?: AnchorHTMLAttributes<HTMLAnchorElement>["target"]
  readonly rel?: string | undefined
  readonly ref?: Ref<HTMLButtonElement & HTMLAnchorElement>
}

/** The only button. */
export const Button = ({
  variant = "secondary",
  fill,
  size = "md",
  icon: Icon,
  iconEnd: IconEnd,
  pending = false,
  disabled = false,
  disabledReason,
  shortcut,
  showShortcut = false,
  href,
  target,
  rel,
  type = "button",
  className,
  children,
  onClick,
  ref,
  ...props
}: ButtonProps) => {
  const reasonId = useId()
  const hasReason = disabledReason !== undefined && disabledReason !== null && disabledReason !== ""
  const unusable = disabled || hasReason
  const iconClass = ICON_SIZES[size]
  const look = cx(
    "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap select-none",
    "transition-[background-color,border-color,color,box-shadow,opacity] duration-fast",
    "motion-safe:not-data-disabled:active:translate-y-[0.5px]",
    "data-disabled:cursor-not-allowed aria-busy:cursor-progress",
    focusRing,
    variant === "link" ? "h-auto gap-1 rounded-sm px-0 text-body" : SIZES[size],
    variant === "primary" && fill !== undefined && fill !== null
      ? buttonColorLook(fill)
      : BUTTON_LOOKS[variant],
    className,
  )
  const content = (
    <>
      {pending ? (
        <Spinner size={size === "sm" ? 14 : 16} />
      ) : Icon ? (
        <Icon aria-hidden className={cx("shrink-0", iconClass)} />
      ) : null}
      {children === undefined || children === null ? null : (
        <span className="truncate">{children}</span>
      )}
      {IconEnd ? <IconEnd aria-hidden className={cx("shrink-0", iconClass)} /> : null}
      {showShortcut && shortcut !== undefined ? (
        // The label alone names the button: the keys are for the eye.
        <span aria-hidden className="ml-0.5 inline-flex">
          <KeyCombo keys={shortcut} variant={variant === "primary" ? "onPrimary" : "default"} />
        </span>
      ) : null}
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
        rel={target === "_blank" ? (rel ?? "noreferrer noopener") : rel}
        role={unusable ? "link" : undefined}
        tabIndex={unusable && !hasReason ? -1 : props.tabIndex}
      >
        {content}
      </a>
    ) : (
      <button {...props} {...shared} type={type} disabled={disabled && !hasReason}>
        {content}
      </button>
    )
  return (
    <Tooltip
      content={hasReason ? disabledReason : undefined}
      shortcut={showShortcut ? undefined : shortcut}
    >
      {element}
    </Tooltip>
  )
}
