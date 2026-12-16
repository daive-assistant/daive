import { CircleCheck, CircleDashed, TriangleExclamationPoint } from "lucide-react"
import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useReducedMotion } from "../internal/useReducedMotion.ts"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon } from "../types.ts"
import { type FormSectionStatus, issuesOf } from "./FormSection.tsx"

/**
 * The blocks of a guided editor, v0's agent editor: the form in `step` sections on the left, a
 * sticky column on the right with the outline (`FormOutline`) and what the form will do (`Steps`),
 * the `FormActionBar` at the bottom; `IssueList` under a field, `Tagline` for a value in code.
 */

export interface EditorLayoutProps {
  /** The form: `FormSection variant="step"` cards, then a `FormActionBar`. */
  readonly children: ReactNode
  /** The sticky column, from 1280 px of window: a `FormOutline`, a preview. */
  readonly aside?: ReactNode
  /**
   * Above the form below 1280 px, where the column does not show: the outline as a row of
   * chips (`FormOutline variant="chips"`), so that its jumps and counts stay.
   */
  readonly top?: ReactNode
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
  top,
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
      <div className="flex min-w-0 flex-col gap-5">
        {top === undefined ? null : (
          <div className={container ? "@[1100px]:hidden" : "xl:hidden"}>{top}</div>
        )}
        {children}
      </div>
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

export interface OutlineSection {
  /** The id of its `FormSection`. */
  readonly id: string
  readonly title: ReactNode
  readonly status: FormSectionStatus
  /** Unfilled, it says "to fill in"; an optional one stays quiet. */
  readonly required?: boolean | undefined
}

export interface FormOutlineProps {
  readonly sections: ReadonlyArray<OutlineSection>
  /** Its title; "Contents" by default. */
  readonly title?: ReactNode
  /** Instead of scrolling to the section (the URL's hash is the page's). */
  readonly onSelect?: ((id: string) => void) | undefined
  /** `card`: the column's list; `chips`: one row of chips, above a narrow form. */
  readonly variant?: "card" | "chips" | undefined
  readonly className?: string | undefined
}

/** Scrolls a section into view and puts the focus on its first field. */
export const scrollToSection = (id: string, smooth = true) => {
  const section = document.getElementById(id)
  if (section === null) return
  section.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" })
  section
    .querySelector<HTMLElement>("input, textarea, select, button[role=combobox], [role=radio]")
    ?.focus({ preventScroll: true })
}

/**
 * The outline of an editor, v0's: a card listing the sections, each with where it stands (a red
 * triangle and its issue count, a green check once done, a dashed circle and "to fill in" while
 * a required one is empty); a click scrolls to it.
 */
export const FormOutline = ({
  sections,
  title,
  onSelect,
  variant = "card",
  className,
}: FormOutlineProps) => {
  const t = useT(ComponentsMessages)
  const reduced = useReducedMotion()
  const label = title ?? t("outline")
  const select = (id: string) =>
    onSelect === undefined ? scrollToSection(id, !reduced) : onSelect(id)
  if (variant === "chips") {
    return (
      <nav aria-label={typeof label === "string" ? label : t("outline")} className={className}>
        <ol className="flex flex-wrap gap-1.5">
          {sections.map((section) => {
            const issues = issuesOf(section.status)
            const done = section.status === "done"
            return (
              <li key={section.id}>
                <button
                  type="button"
                  onClick={() => select(section.id)}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-small transition-colors duration-fast",
                    issues > 0
                      ? "border-danger-line bg-danger-soft text-danger"
                      : "border-default bg-raised text-primary hover:bg-hover/60",
                    focusRing,
                  )}
                >
                  {issues > 0 ? (
                    <TriangleExclamationPoint aria-hidden className="size-3.5 shrink-0" />
                  ) : done ? (
                    <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success-dot" />
                  ) : (
                    <CircleDashed aria-hidden className="size-3.5 shrink-0 text-disabled" />
                  )}
                  {section.title}
                  {issues > 0 ? (
                    <span className="font-medium tabular-nums">
                      <span aria-hidden>{issues}</span>
                      <span className="sr-only">{t("issues", { n: issues })}</span>
                    </span>
                  ) : done ? (
                    <span className="sr-only">{t("sectionDone")}</span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>
    )
  }
  return (
    <nav
      aria-label={typeof label === "string" ? label : t("outline")}
      className={cx("rounded-2xl border border-default bg-raised p-2 shadow-xs", className)}
    >
      <p className="px-2.5 pt-1.5 pb-1 text-caption font-semibold tracking-wider text-tertiary uppercase">
        {label}
      </p>
      <ol>
        {sections.map((section) => {
          const issues = issuesOf(section.status)
          const done = section.status === "done"
          const required = section.required ?? section.status === "pending"
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => select(section.id)}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-body text-primary",
                  "transition-colors duration-fast hover:bg-hover/60",
                  focusRing,
                )}
              >
                {issues > 0 ? (
                  <TriangleExclamationPoint
                    aria-hidden
                    className="size-4 shrink-0 text-danger-dot"
                  />
                ) : done ? (
                  <CircleCheck aria-hidden className="size-4 shrink-0 text-success-dot" />
                ) : (
                  <CircleDashed
                    aria-hidden
                    className={cx("size-4 shrink-0", required ? "text-tertiary" : "text-disabled")}
                  />
                )}
                <span className="min-w-0 flex-1 truncate">{section.title}</span>
                {issues > 0 ? (
                  <span className="text-small font-medium text-danger tabular-nums">
                    <span aria-hidden>{issues}</span>
                    <span className="sr-only">{t("issues", { n: issues })}</span>
                  </span>
                ) : done ? (
                  <span className="sr-only">{t("sectionDone")}</span>
                ) : required ? (
                  <span className="text-caption text-tertiary">{t("toFill")}</span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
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
