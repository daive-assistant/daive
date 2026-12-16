import { BookOpen, CircleQuestionMark } from "lucide-react"
import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { IconButton } from "../primitives/IconButton.tsx"

export interface DocsLinkProps {
  /** The docs page, `#/docs/core/sessions#composer`: a real link (Shift+click opens a tab). */
  readonly href?: string | undefined
  /** Or what a click does, when the host opens the docs itself. */
  readonly onClick?: (() => void) | undefined
  /** What it explains (default: "Help on this page" / "Learn more"). */
  readonly label?: ReactNode
  /** `icon`: a "?" button in a header; `text`: "Learn more" after a help line. */
  readonly variant?: "icon" | "text" | undefined
  readonly className?: string | undefined
}

/**
 * The way to the docs page of a field or a form section (`Field.helpLink`, `FormSection.help`). It
 * only looks; the app decides where it leads. Internal: a page's "?" is the SDK's `HelpLink`,
 * which knows the docs.
 */
export const DocsLink = ({ href, onClick, label, variant = "icon", className }: DocsLinkProps) => {
  const t = useT(ComponentsMessages)
  if (variant === "icon") {
    return (
      <IconButton
        icon={CircleQuestionMark}
        label={label ?? t("helpPage")}
        size="sm"
        href={href}
        onClick={onClick}
        className={className}
      />
    )
  }
  const look = cx(
    "inline-flex items-center gap-1 rounded-sm text-small text-link underline decoration-link-line decoration-1 underline-offset-3",
    "transition-colors duration-fast hover:decoration-link-line-hover",
    focusRing,
    className,
  )
  const inner = (
    <>
      <BookOpen aria-hidden className="size-3.5 shrink-0 text-secondary" />
      {label ?? t("learnMore")}
    </>
  )
  return href === undefined ? (
    <button type="button" onClick={onClick} className={look}>
      {inner}
    </button>
  ) : (
    <a href={href} onClick={onClick} className={look}>
      {inner}
    </a>
  )
}
