import { TriangleExclamationPoint } from "lucide-react"
import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import type { LucideIcon } from "../types.ts"

/**
 * The blocks of a guided editor, v0's agent editor: the form in `step` sections on the left, a
 * sticky column on the right with what the form will do (`Steps`), the `FormActionBar` at the
 * bottom; `IssueList` under a field, `Tagline` for a value in code.
 */

export interface EditorLayoutProps {
  /** The form: `FormSection variant="step"` cards, then a `FormActionBar`. */
  readonly children: ReactNode
  /** The sticky column, from 1280 px of window: a preview. */
  readonly aside?: ReactNode
  /**
   * `container`: the column shows once the editor's container (an `@container` ancestor) is
   * 1100 px wide, not the window: an editor beside a docked session. `viewport` by default.
   */
  readonly responsive?: "viewport" | "container" | undefined
  readonly className?: string | undefined
}

/**
 * The form and, beside it from 1280 px, a 264 px column that stays in view; taller than the
 * window, the column scrolls on its own.
 */
export const EditorLayout = ({
  children,
  aside,
  responsive = "viewport",
  className,
}: EditorLayoutProps) => {
  const container = responsive === "container"
  return (
    <div
      className={cx(
        "grid min-w-0 gap-8",
        aside !== undefined &&
          (container
            ? "@[1100px]:grid-cols-[minmax(0,1fr)_16.5rem]"
            : "xl:grid-cols-[minmax(0,1fr)_16.5rem]"),
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
      {aside === undefined ? null : (
        <aside className={container ? "hidden @[1100px]:block" : "hidden xl:block"}>
          <div className="sticky top-6 -m-1 flex max-h-[calc(100vh-8rem)] flex-col gap-4 overflow-y-auto overscroll-contain p-1">
            {aside}
          </div>
        </aside>
      )}
    </div>
  )
}

export interface IssueListProps {
  /** What is wrong, one sentence each. */
  readonly issues: ReadonlyArray<ReactNode>
  /** For the field's `aria-describedby`. */
  readonly id?: string | undefined
  readonly className?: string | undefined
}

/** The issues of a field, under it, each with a red triangle (v0's `Issues`). */
export const IssueList = ({ issues, id, className }: IssueListProps) =>
  issues.length === 0 ? null : (
    <ul id={id} className={cx("flex flex-col gap-1", className)}>
      {issues.map((issue, index) => (
        <li key={index} className="flex items-start gap-1.5 text-small text-danger">
          <TriangleExclamationPoint aria-hidden className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">{issue}</span>
        </li>
      ))}
    </ul>
  )

export interface PreviewCardProps {
  readonly title: ReactNode
  readonly icon?: LucideIcon | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/** A card of the editor's column: "At launch", a summary of what saving writes. */
export const PreviewCard = ({ title, icon: Icon, children, className }: PreviewCardProps) => (
  <section className={cx("rounded-2xl border border-default bg-raised p-4 shadow-xs", className)}>
    <h3 className="flex items-center gap-2 text-heading font-semibold text-primary">
      {Icon === undefined ? null : <Icon aria-hidden className="size-4 text-accent" />}
      {title}
    </h3>
    <div className="mt-4">{children}</div>
  </section>
)

/** Numbered steps on a dashed line, v0's "At launch". */
export const Steps = ({
  children,
  className,
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
}) => (
  <ol
    className={cx(
      "ml-2.5 flex flex-col gap-4 border-l border-dashed border-default pl-[18px]",
      className,
    )}
  >
    {children}
  </ol>
)

export interface StepProps {
  readonly number: number
  readonly title: ReactNode
  /** Nothing happens at this step with what the form holds: its number and title in grey. */
  readonly muted?: boolean | undefined
  readonly children?: ReactNode
}

/** One step: a violet number on the line (grey when muted), a title, a line of detail. */
export const Step = ({ number, title, muted = false, children }: StepProps) => (
  <li className="relative">
    <span
      aria-hidden
      className={cx(
        "absolute top-0 -left-[29px] flex size-5 items-center justify-center rounded-full text-[10px] font-semibold ring-4 ring-raised",
        muted ? "bg-sunken text-tertiary" : "bg-accent text-accent-fg",
      )}
    >
      {number}
    </span>
    <p className={cx("text-[13px] font-medium", muted ? "text-tertiary" : "text-primary")}>
      {title}
    </p>
    {children === undefined ? null : (
      <div className="mt-0.5 text-small leading-relaxed text-secondary">{children}</div>
    )}
  </li>
)

/** A value in code, small and grey: a model, `auto`, `effort high`. */
export const Tagline = ({ children }: { readonly children: ReactNode }) => (
  <span className="rounded-sm bg-sunken px-1.5 py-px font-mono text-[11px] text-secondary">
    {children}
  </span>
)
