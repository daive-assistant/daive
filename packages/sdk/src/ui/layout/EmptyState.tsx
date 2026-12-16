import { ChevronRight, RotateCw, TriangleExclamationPoint } from "lucide-react"
import type { ReactNode } from "react"
import { CodeBlock } from "../content/CodeBlock.tsx"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import type { LucideIcon } from "../types.ts"

export interface EmptyStateProps {
  readonly icon?: LucideIcon | undefined
  /** What is not there: "No script". Left out when the page's header says it already. */
  readonly title?: ReactNode
  /** What it is and why I would want one, in one sentence. */
  readonly description?: ReactNode
  /** The next step: a primary `Button` (required for a page's empty state, P5). */
  readonly primary?: ReactNode
  readonly secondary?: ReactNode
  /** A `HelpLink`. */
  readonly help?: ReactNode
  /** `hero` fills a page's body, `section` a part of it, `inline` is one line. */
  readonly size?: "hero" | "section" | "inline" | undefined
  /** The title's element: `h1` when the empty state is the whole page (Not found). */
  readonly titleAs?: "p" | "h1" | "h2" | undefined
  /**
   * v0's dashed card around it (default for `section`); off inside a card, a popover or a
   * dialog, and for `hero`.
   */
  readonly framed?: boolean | undefined
  readonly className?: string | undefined
}

/**
 * What a place shows when it has nothing, and how to get something, v0's: a dashed card, a grey
 * icon, one sentence, the next step.
 */
export const EmptyState = ({
  icon: Icon,
  title,
  description,
  primary,
  secondary,
  help,
  size = "section",
  titleAs: Title = "p",
  framed,
  className,
}: EmptyStateProps) => {
  if (size === "inline") {
    return (
      // In a narrow column the button goes under the sentence rather than squeezing it.
      <div
        className={cx("flex flex-wrap items-center gap-2 py-2 text-body text-secondary", className)}
      >
        {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-tertiary" /> : null}
        <span className="min-w-0 flex-1 basis-56">{title}</span>
        {primary}
      </div>
    )
  }
  const hero = size === "hero"
  const frame = framed ?? !hero
  // A title alone is v0's one grey sentence; with a description, it reads as a title.
  const lone = description === undefined
  return (
    <div
      className={cx(
        "flex flex-col items-center text-center",
        hero ? "gap-4 px-6 py-20" : "gap-2 px-6 py-10",
        frame && "rounded-xl border border-dashed border-strong",
        className,
      )}
    >
      {Icon ? (
        hero ? (
          <span className="mb-1 flex size-12 items-center justify-center rounded-xl bg-working-soft text-accent ring-1 ring-working-line/60">
            <Icon aria-hidden className="size-6" />
          </span>
        ) : (
          <Icon aria-hidden className="size-5 text-tertiary" />
        )
      ) : null}
      <div className="flex max-w-[440px] flex-col gap-1">
        {title === undefined ? null : (
          <Title
            className={cx(
              hero
                ? "text-display-sm text-primary"
                : lone
                  ? "text-body text-secondary"
                  : "text-body font-medium text-primary",
            )}
          >
            {title}
          </Title>
        )}
        {description === undefined ? null : (
          <p className="text-body text-secondary">{description}</p>
        )}
      </div>
      {primary === undefined && secondary === undefined ? null : (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {secondary}
          {primary}
        </div>
      )}
      {help}
    </div>
  )
}

export interface ErrorStateProps {
  /** What could not be done: "The sessions could not be read". */
  readonly title: ReactNode
  /** Why, and what to do: the server's message, rendered. */
  readonly message?: ReactNode
  /** Technical detail, folded in a code block. */
  readonly detail?: string | undefined
  readonly onRetry?: (() => void) | undefined
  readonly secondary?: ReactNode
  readonly size?: "page" | "section" | undefined
  readonly className?: string | undefined
}

/**
 * Something failed where content should be, v0's red card: a triangle, what failed, why and what
 * to do, [Retry] on the right.
 */
export const ErrorState = ({
  title,
  message,
  detail,
  onRetry,
  secondary,
  size = "section",
  className,
}: ErrorStateProps) => {
  const t = useT(ComponentsMessages)
  const page = size === "page"
  return (
    <div
      role="alert"
      className={cx(
        "flex flex-wrap items-start gap-x-3 gap-y-3 rounded-xl border border-danger-line bg-danger-soft p-4 text-body text-danger",
        page && "mt-2",
        className,
      )}
    >
      <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <p className="font-medium">{title}</p>
        {message === undefined ? null : <div className="opacity-90">{message}</div>}
        {detail === undefined ? null : <ErrorDetail detail={detail} />}
      </div>
      {onRetry === undefined && secondary === undefined ? null : (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {secondary}
          {onRetry === undefined ? null : (
            <Button size="sm" icon={RotateCw} onClick={onRetry}>
              {t("retry")}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

const ErrorDetail = ({ detail }: { readonly detail: string }) => {
  const t = useT(ComponentsMessages)
  return (
    <details className="group/detail mt-1 w-full text-left">
      <summary
        className={cx(
          "flex w-fit cursor-pointer list-none items-center gap-1 rounded-md py-0.5",
          "text-small opacity-80 hover:opacity-100 [&::-webkit-details-marker]:hidden",
          focusRing,
        )}
      >
        <ChevronRight
          aria-hidden
          className="size-3.5 transition-transform duration-base group-open/detail:rotate-90"
        />
        {t("technicalDetail")}
      </summary>
      <CodeBlock code={detail} wrap bare className="mt-2" />
    </details>
  )
}
