import { CircleExclamationPoint, TriangleExclamationPoint } from "lucide-react"
import { type ReactNode, useId } from "react"
import { DocsLink } from "../help/DocsLink.tsx"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"

/** What a `Field` gives its control, so that label, help and error are wired to it. */
export interface FieldIds {
  /** The control's `id`, which the label points to. */
  readonly id: string
  /** The label's own `id`, for controls named by `aria-labelledby` (a radio group). */
  readonly labelId: string
  /** `aria-describedby`: the help and the message, when there are. */
  readonly describedBy: string | undefined
  readonly invalid: boolean
}

export interface FieldProps {
  readonly label: ReactNode
  /** Beside the label, out of the control's name: v0's `code ← source · facultatif` line. */
  readonly labelAside?: ReactNode
  /** One sentence under the control. */
  readonly help?: ReactNode
  /** A docs page: "Learn more" after the help. */
  readonly helpLink?: string | undefined
  /** What is wrong with the value: danger, and `aria-invalid`. */
  readonly error?: ReactNode
  /** What to check, without blocking. */
  readonly warning?: ReactNode
  /** Where a prefilled value comes from: a chip under the control. */
  readonly source?: ReactNode
  /** An "required" chip after the label, in words, not an asterisk; "(required)" in its name. */
  readonly required?: boolean | undefined
  /** `stacked`: label above; `inline`: a preference row, the control on the right from 640 px. */
  readonly layout?: "stacked" | "inline" | undefined
  /** An id for the control (default: generated). */
  readonly id?: string | undefined
  readonly children: (ids: FieldIds) => ReactNode
  readonly className?: string | undefined
}

const present = (node: ReactNode) =>
  node !== undefined && node !== null && node !== false && node !== ""

/**
 * A labelled control: `<label for>`, `aria-describedby` on the help and the message,
 * `aria-invalid` with an error. The control comes from `children`, which receives the ids.
 */
export const Field = ({
  label,
  labelAside,
  help,
  helpLink,
  error,
  warning,
  source,
  required = false,
  layout = "stacked",
  id,
  children,
  className,
}: FieldProps) => {
  const t = useT(ComponentsMessages)
  const ownId = useId()
  const controlId = id ?? ownId
  const labelId = `${controlId}-label`
  const helpId = `${controlId}-help`
  const messageId = `${controlId}-message`
  const hasHelp = present(help) || helpLink !== undefined
  const hasError = present(error)
  const hasWarning = !hasError && present(warning)
  const describedBy =
    [hasHelp ? helpId : null, hasError || hasWarning ? messageId : null]
      .filter((part) => part !== null)
      .join(" ") || undefined
  const ids: FieldIds = { id: controlId, labelId, describedBy, invalid: hasError }
  const labelTag = (
    <label
      id={labelId}
      htmlFor={controlId}
      className="flex flex-wrap items-baseline gap-x-1.5 text-body font-medium text-primary"
    >
      {label}
      {required ? (
        <>
          {/* A small chip to the eye; "(required)" stays in the control's name. */}
          <span
            aria-hidden
            className="self-center rounded-md bg-sunken px-1.5 py-px text-caption font-normal text-secondary ring-1 ring-default ring-inset"
          >
            {t("requiredChip")}
          </span>
          <span className="sr-only">{t("required")}</span>
        </>
      ) : null}
    </label>
  )
  const title =
    labelAside === undefined ? (
      labelTag
    ) : (
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {labelTag}
        {labelAside}
      </div>
    )
  const helpLine = hasHelp ? (
    <p id={helpId} className="text-small text-secondary">
      {help}
      {present(help) && helpLink !== undefined ? " " : null}
      {helpLink === undefined ? null : (
        <DocsLink variant="text" href={helpLink} className="align-baseline" />
      )}
    </p>
  ) : null
  const message = hasError ? (
    <p id={messageId} className="flex items-start gap-1.5 text-small text-danger">
      <CircleExclamationPoint aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{error}</span>
    </p>
  ) : hasWarning ? (
    <p id={messageId} className="flex items-start gap-1.5 text-small text-warning">
      <TriangleExclamationPoint aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{warning}</span>
    </p>
  ) : null
  const sourceLine = present(source) ? (
    <div className="flex flex-wrap items-center gap-1">{source}</div>
  ) : null

  if (layout === "inline") {
    return (
      <div className={cx("@container", className)}>
        <div className="grid gap-x-8 gap-y-2 @[640px]:grid-cols-[minmax(0,1fr)_auto] @[640px]:items-center">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title}
            {helpLine}
          </div>
          <div className="flex min-w-0 items-center @[640px]:justify-end">{children(ids)}</div>
          {sourceLine === null && message === null ? null : (
            <div className="flex flex-col gap-1 @[640px]:col-span-2">
              {sourceLine}
              {message}
            </div>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      {title}
      {children(ids)}
      {sourceLine}
      {helpLine}
      {message}
    </div>
  )
}
