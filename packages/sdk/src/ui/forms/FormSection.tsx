import { BookOpen, Circle, CircleCheck, CircleDashed, CircleExclamationPoint } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { DocsLink } from "../help/DocsLink.tsx"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon } from "../types.ts"

/** Where a section of an editor stands, on its header and for the step it is in (`Wizard`). */
export type FormSectionStatus = "done" | "pending" | "empty" | { readonly issues: number }

/** How many issues a status counts (0 unless it has some). */
export const issuesOf = (status: FormSectionStatus | undefined): number =>
  typeof status === "object" ? status.issues : 0

/**
 * Where a group of sections stands as one: every issue of theirs, else to complete while one of
 * them is, else complete once one of them is.
 */
export const mergedStatus = (statuses: ReadonlyArray<FormSectionStatus>): FormSectionStatus => {
  const issues = statuses.reduce((sum, status) => sum + issuesOf(status), 0)
  if (issues > 0) return { issues }
  if (statuses.includes("pending")) return "pending"
  return statuses.includes("done") ? "done" : "empty"
}

export interface FormSectionProps {
  /** The anchor a problem in it leads to. */
  readonly id: string
  readonly title: ReactNode
  /** One sentence of help under the title. */
  readonly description?: ReactNode
  /** Its docs page: "Learn more" after the description. */
  readonly help?: string | undefined
  readonly status?: FormSectionStatus | undefined
  /**
   * `plain`: a title over its fields. `card`: the fields in a raised box, one per row with lines
   * between (Settings). `step`: v0's guided editor, the whole section a card with an icon, its
   * number, its help, its docs on demand; its border turns red while it has issues.
   */
  readonly variant?: "plain" | "card" | "step" | undefined
  /** `step`: the icon in its violet box. */
  readonly icon?: LucideIcon | undefined
  /** `step`: its number in the editor, on the icon's corner. */
  readonly step?: number | undefined
  /** `step`: "optional" after the title. */
  readonly optional?: boolean | undefined
  /** `step`: what a "Docs" button unfolds above the fields. */
  readonly docs?: ReactNode
  /** On the right of the title. */
  readonly actions?: ReactNode
  /** `step`: its title's level, `h2` by default; `h3` under the title of a wizard's step. */
  readonly level?: 2 | 3 | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/** A titled group of fields, with its help and, in an editor, how complete it is. */
export const FormSection = (props: FormSectionProps) =>
  props.variant === "step" ? <StepSection {...props} /> : <PlainSection {...props} />

const PlainSection = ({
  id,
  title,
  description,
  help,
  status,
  variant = "plain",
  actions,
  children,
  className,
}: FormSectionProps) => {
  const titleId = useId()
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cx("flex min-w-0 scroll-mt-24 flex-col gap-3", className)}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={titleId} className="text-heading font-semibold text-primary">
            {title}
          </h2>
          {description === undefined && help === undefined ? null : (
            <p className="text-body text-secondary">
              {description}
              {description !== undefined && help !== undefined ? " " : null}
              {help === undefined ? null : <DocsLink variant="text" href={help} />}
            </p>
          )}
        </div>
        {status === undefined && actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            {status === undefined ? null : <SectionStatus status={status} />}
          </div>
        )}
      </div>
      {variant === "card" ? (
        // v0's preference rows: a white card, radius 12, lines between, 16 px around each.
        <div className="flex flex-col divide-y divide-subtle rounded-xl border border-default bg-raised shadow-xs [&>*]:px-4 [&>*]:py-4">
          {children}
        </div>
      ) : (
        <div className="flex flex-col gap-5">{children}</div>
      )}
    </section>
  )
}

/** The docs of a section, on demand: the "Docs" button and, once pressed, what it unfolds. */
export const useSectionDocs = (
  docs: ReactNode,
): { readonly toggle: ReactNode; readonly panel: ReactNode } => {
  const t = useT(ComponentsMessages)
  const id = useId()
  const [open, setOpen] = useState(false)
  if (docs === undefined) return { toggle: null, panel: null }
  return {
    toggle: (
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className={cx(
          "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-small font-medium transition-colors duration-fast",
          open ? "bg-working-soft text-accent" : "text-secondary hover:bg-hover hover:text-primary",
          focusRing,
        )}
      >
        <BookOpen aria-hidden className="size-3.5" />
        {t("docs")}
      </button>
    ),
    panel: open ? (
      <div
        id={id}
        className="space-y-2.5 rounded-xl bg-sunken/60 px-4 py-3.5 text-[13px] leading-relaxed text-secondary ring-1 ring-default/70 [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1"
      >
        {docs}
      </div>
    ) : null,
  }
}

const StepSection = ({
  id,
  title,
  description,
  help,
  status,
  icon: Icon,
  step,
  optional = false,
  docs,
  actions,
  level = 2,
  children,
  className,
}: FormSectionProps) => {
  const t = useT(ComponentsMessages)
  const Heading = level === 3 ? "h3" : "h2"
  const titleId = useId()
  const unfolded = useSectionDocs(docs)
  const failing = issuesOf(status) > 0
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-issues={failing ? "" : undefined}
      className={cx(
        "min-w-0 scroll-mt-6 rounded-2xl border bg-raised shadow-xs transition-colors duration-fast",
        failing ? "border-danger-line" : "border-default",
        className,
      )}
    >
      <header className="flex items-start gap-3.5 px-5 pt-5">
        {Icon === undefined ? null : (
          <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-working-soft text-accent ring-1 ring-working-line/60">
            <Icon aria-hidden className="size-[18px]" />
            {step === undefined ? null : (
              <span className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-raised text-[10px] font-semibold text-secondary tabular-nums ring-1 ring-default">
                {step}
              </span>
            )}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <Heading
            id={titleId}
            className="flex flex-wrap items-center gap-x-2 text-[15px] leading-6 font-semibold text-primary"
          >
            {title}
            {optional ? (
              <span className="text-small font-normal text-tertiary">{t("optional")}</span>
            ) : null}
          </Heading>
          {description === undefined && help === undefined ? null : (
            <p className="mt-0.5 text-body text-secondary">
              {description}
              {description !== undefined && help !== undefined ? " " : null}
              {help === undefined ? null : <DocsLink variant="text" href={help} />}
            </p>
          )}
        </div>
        {actions === undefined && docs === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            {unfolded.toggle}
          </div>
        )}
      </header>
      {unfolded.panel === null ? null : <div className="mx-5 mt-4">{unfolded.panel}</div>}
      <div className="flex flex-col gap-4 px-5 pt-4 pb-5">{children}</div>
    </section>
  )
}

/** The status of a section in words and an icon (section header). */
export const SectionStatus = ({ status }: { readonly status: FormSectionStatus }) => {
  const t = useT(ComponentsMessages)
  if (typeof status === "object") {
    return (
      <span className="inline-flex items-center gap-1 text-caption font-medium text-danger">
        <CircleExclamationPoint aria-hidden className="size-3.5 text-danger-dot" />
        {t("issues", { n: status.issues })}
      </span>
    )
  }
  const [Icon, tone, label] =
    status === "done"
      ? ([CircleCheck, "text-success-dot", t("sectionDone")] as const)
      : status === "pending"
        ? ([Circle, "text-waiting-dot", t("sectionPending")] as const)
        : ([CircleDashed, "text-tertiary", t("sectionEmpty")] as const)
  return (
    <span className="inline-flex items-center gap-1 text-caption text-tertiary">
      <Icon aria-hidden className={cx("size-3.5", tone)} />
      {label}
    </span>
  )
}
