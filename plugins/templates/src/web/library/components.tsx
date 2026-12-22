import { type ButtonHTMLAttributes, type ReactNode, useId, useState } from "react"

/**
 * The ready components of a template (`@daive/templates`): the look of Daive, in light and in dark,
 * on the theme's tokens. They hold no data and reach nothing. What each takes is written for Claude
 * and for the editor in `shared/library.ts`; a test holds the two together.
 */

export type Tone = "neutral" | "working" | "waiting" | "warning" | "success" | "danger" | "info"

const SOFT: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-soft text-neutral border-neutral-line",
  working: "bg-working-soft text-working border-working-line",
  waiting: "bg-waiting-soft text-waiting border-waiting-line",
  warning: "bg-warning-soft text-warning border-warning-line",
  success: "bg-success-soft text-success border-success-line",
  danger: "bg-danger-soft text-danger border-danger-line",
  info: "bg-info-soft text-info border-info-line",
}

const DOT: Readonly<Record<Tone, string>> = {
  neutral: "bg-neutral-dot",
  working: "bg-working-dot",
  waiting: "bg-waiting-dot",
  warning: "bg-warning-dot",
  success: "bg-success-dot",
  danger: "bg-danger-dot",
  info: "bg-info-dot",
}

const cx = (...classes: ReadonlyArray<string | false | undefined>) =>
  classes.filter((one) => one !== false && one !== undefined).join(" ")

/** The whole view: its title, a line under it, what stands on the right, then its parts. */
export const Page = ({
  title,
  description,
  aside,
  children,
}: {
  readonly title?: ReactNode
  readonly description?: ReactNode
  readonly aside?: ReactNode
  readonly children?: ReactNode
}) => (
  <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5">
    {title === undefined && aside === undefined ? null : (
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-display-sm text-primary">{title}</h1>
          {description === undefined ? null : (
            <p className="mt-1 text-body text-secondary">{description}</p>
          )}
        </div>
        {aside === undefined ? null : <div className="flex items-center gap-2">{aside}</div>}
      </header>
    )}
    {children}
  </main>
)

/** A part of the view under a heading. */
export const Section = ({
  title,
  aside,
  children,
}: {
  readonly title: ReactNode
  readonly aside?: ReactNode
  readonly children?: ReactNode
}) => (
  <section className="flex flex-col gap-3">
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-title text-primary">{title}</h2>
      {aside === undefined ? null : <div className="text-small text-secondary">{aside}</div>}
    </div>
    {children}
  </section>
)

/** A raised box. */
export const Card = ({
  title,
  aside,
  children,
  className,
}: {
  readonly title?: ReactNode
  readonly aside?: ReactNode
  readonly children?: ReactNode
  readonly className?: string
}) => (
  <div className={cx("rounded-xl border border-subtle bg-surface p-4 shadow-xs", className)}>
    {title === undefined ? null : (
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="min-w-0 text-heading text-primary">{title}</h3>
        {aside}
      </div>
    )}
    {children}
  </div>
)

/** Cards side by side, as many as fit. */
export const Grid = ({
  min = 200,
  children,
}: {
  readonly min?: number
  readonly children?: ReactNode
}) => (
  <div
    className="grid gap-3"
    style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}
  >
    {children}
  </div>
)

/** One number, what it counts, and a word about it. */
export const Stat = ({
  label,
  value,
  hint,
  tone,
}: {
  readonly label: ReactNode
  readonly value: ReactNode
  readonly hint?: ReactNode
  readonly tone?: Tone
}) => (
  <div className="rounded-xl border border-subtle bg-surface p-4 shadow-xs">
    <p className="flex items-center gap-1.5 text-small text-secondary">
      {tone === undefined ? null : (
        <span aria-hidden className={cx("size-1.5 rounded-full", DOT[tone])} />
      )}
      {label}
    </p>
    <p className="mt-1 text-display text-primary tabular-nums">{value}</p>
    {hint === undefined ? null : <p className="mt-0.5 text-small text-tertiary">{hint}</p>}
  </div>
)

/** A word with a tone: never the color alone. */
export const Badge = ({
  tone = "neutral",
  children,
}: {
  readonly tone?: Tone
  readonly children?: ReactNode
}) => (
  <span
    className={cx(
      "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-caption font-medium",
      SOFT[tone],
    )}
  >
    {children}
  </span>
)

/** A box that says something: a title, a sentence, its tone. */
export const Note = ({
  tone = "info",
  title,
  children,
}: {
  readonly tone?: Tone
  readonly title?: ReactNode
  readonly children?: ReactNode
}) => (
  <div className={cx("rounded-xl border px-4 py-3 text-body", SOFT[tone])}>
    {title === undefined ? null : <p className="font-semibold">{title}</p>}
    {children}
  </div>
)

/** What stands where there is nothing. */
export const Empty = ({
  title,
  children,
}: {
  readonly title: ReactNode
  readonly children?: ReactNode
}) => (
  <div className="rounded-xl border border-dashed border-default px-4 py-8 text-center">
    <p className="text-heading text-primary">{title}</p>
    {children === undefined ? null : (
      <p className="mx-auto mt-1 max-w-md text-body text-secondary">{children}</p>
    )}
  </div>
)

/** Columns side by side, each with its cards; they scroll when they do not fit. */
export const Board = ({ children }: { readonly children?: ReactNode }) => (
  <div className="flex gap-3 overflow-x-auto pb-2">{children}</div>
)

export const Column = ({
  title,
  count,
  tone = "neutral",
  children,
}: {
  readonly title: ReactNode
  readonly count?: number
  readonly tone?: Tone
  readonly children?: ReactNode
}) => (
  <section className="flex w-64 min-w-56 flex-1 flex-col gap-2 rounded-xl bg-sunken p-2.5">
    <h2 className="flex items-center gap-2 px-1 text-heading text-primary">
      <span aria-hidden className={cx("size-2 rounded-full", DOT[tone])} />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {count === undefined ? null : (
        <span className="text-small text-secondary tabular-nums">{count}</span>
      )}
    </h2>
    {children}
  </section>
)

/** Rows under one another, a line between two. */
export const List = ({ children }: { readonly children?: ReactNode }) => (
  <ul className="divide-y divide-subtle overflow-hidden rounded-xl border border-subtle bg-surface">
    {children}
  </ul>
)

export const Row = ({
  title,
  detail,
  aside,
}: {
  readonly title: ReactNode
  readonly detail?: ReactNode
  readonly aside?: ReactNode
}) => (
  <li className="flex min-h-row items-center gap-3 px-4 py-2.5">
    <div className="min-w-0 flex-1">
      <p className="text-body font-medium text-primary [overflow-wrap:anywhere]">{title}</p>
      {detail === undefined ? null : <p className="text-small text-secondary">{detail}</p>}
    </div>
    {aside === undefined ? null : <div className="flex shrink-0 items-center gap-2">{aside}</div>}
  </li>
)

export interface TableColumn<Row> {
  readonly label: ReactNode
  readonly cell: (row: Row) => ReactNode
  /** Numbers: on the right, their digits aligned. */
  readonly number?: boolean
}

/** Rows in columns; it scrolls sideways when it does not fit. */
export const Table = <Row,>({
  columns,
  rows,
  empty = "Nothing here.",
}: {
  readonly columns: ReadonlyArray<TableColumn<Row>>
  readonly rows: ReadonlyArray<Row>
  readonly empty?: ReactNode
}) => (
  <div className="overflow-x-auto rounded-xl border border-subtle bg-surface">
    <table className="w-full border-collapse text-left text-body">
      <thead>
        <tr className="border-b border-subtle bg-sunken text-small text-secondary">
          {columns.map((column, index) => (
            <th
              key={index}
              scope="col"
              className={cx("px-4 py-2 font-medium", column.number === true && "text-right")}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-subtle">
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="px-4 py-6 text-center text-secondary">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((row, at) => (
            <tr key={at}>
              {columns.map((column, index) => (
                <td
                  key={index}
                  className={cx(
                    "px-4 py-2 text-primary",
                    column.number === true && "text-right tabular-nums",
                  )}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
)

/** How far along something is, from 0 to 1. */
export const Progress = ({
  value,
  label,
  tone = "info",
}: {
  readonly value: number
  readonly label: string
  readonly tone?: Tone
}) => {
  const part = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(part * 100)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-hover"
    >
      <div className={cx("h-full rounded-full", DOT[tone])} style={{ width: `${part * 100}%` }} />
    </div>
  )
}

export interface BarItem {
  readonly label: string
  readonly value: number
  /** What is written beside the bar; the value without it. */
  readonly text?: string
}

/** Horizontal bars, the longest full: how the values compare. */
export const Bars = ({
  items,
  label,
}: {
  readonly items: ReadonlyArray<BarItem>
  readonly label: string
}) => {
  const most = Math.max(0, ...items.map((one) => one.value))
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {items.map((one, index) => (
        <li key={index} className="grid grid-cols-[minmax(5rem,10rem)_1fr_auto] items-center gap-3">
          <span className="truncate text-small text-secondary" title={one.label}>
            {one.label}
          </span>
          <span className="h-3 rounded-sm bg-hover">
            <span
              className="block h-full rounded-sm bg-chart-1"
              style={{ width: `${most <= 0 ? 0 : (Math.max(0, one.value) / most) * 100}%` }}
            />
          </span>
          <span className="text-small font-medium text-primary tabular-nums">
            {one.text ?? formatNumber(one.value)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** A button for what the view itself does (sort, unfold), or, `primary`, what a form ends with. */
export const Button = ({
  children,
  pressed,
  primary = false,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly pressed?: boolean
  readonly primary?: boolean
}) => (
  <button
    type="button"
    {...rest}
    aria-pressed={pressed}
    className={cx(
      "inline-flex h-control-sm items-center gap-1.5 rounded-lg border px-2.5 text-small font-medium outline-focus transition-colors focus-visible:outline-2",
      primary
        ? "border-primary bg-primary text-primary-fg hover:bg-primary-hover disabled:opacity-50"
        : cx(
            "border-field-line text-primary hover:bg-field-hover disabled:text-disabled",
            pressed === true ? "bg-selected" : "bg-field",
          ),
    )}
  >
    {children}
  </button>
)

/** What a field of a form is called, what helps to fill it in, and what is wrong with it. */
interface FieldWords {
  readonly label: ReactNode
  readonly help?: ReactNode
  readonly error?: ReactNode
}

const FIELD =
  "w-full rounded-lg border border-field-line bg-field px-2.5 text-body text-primary outline-focus placeholder:text-tertiary hover:bg-field-hover focus-visible:outline-2 disabled:text-disabled aria-invalid:border-danger-line"

/** What stands around a control: its label over it, its help or its error under it. */
const Labelled = ({
  label,
  help,
  error,
  children,
}: FieldWords & {
  readonly children: (ids: {
    readonly id: string
    readonly "aria-describedby": string | undefined
    readonly "aria-invalid": boolean
  }) => ReactNode
}) => {
  const id = useId()
  const wrong = error !== undefined && error !== null && error !== false && error !== ""
  const said = wrong ? error : help
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small font-medium text-primary">
        {label}
      </label>
      {children({
        id,
        "aria-describedby": said === undefined ? undefined : `${id}-said`,
        "aria-invalid": wrong,
      })}
      {said === undefined ? null : (
        <p id={`${id}-said`} className={cx("text-small", wrong ? "text-danger" : "text-secondary")}>
          {said}
        </p>
      )}
    </div>
  )
}

/** A text to type, on one line or several. */
export const TextField = ({
  value,
  onChange,
  multiline = false,
  placeholder,
  disabled,
  ...words
}: FieldWords & {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly multiline?: boolean
  readonly placeholder?: string
  readonly disabled?: boolean
}) => (
  <Labelled {...words}>
    {(ids) =>
      multiline ? (
        <textarea
          {...ids}
          rows={5}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={cx(FIELD, "py-2")}
        />
      ) : (
        <input
          {...ids}
          type="text"
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={cx(FIELD, "h-control-md")}
        />
      )
    }
  </Labelled>
)

/** One value among several. */
export const SelectField = ({
  value,
  onChange,
  options,
  disabled,
  ...words
}: FieldWords & {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  readonly disabled?: boolean
}) => (
  <Labelled {...words}>
    {(ids) => (
      <select
        {...ids}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cx(FIELD, "h-control-md")}
      >
        {options.map((one) => (
          <option key={one.value} value={one.value}>
            {one.label}
          </option>
        ))}
      </select>
    )}
  </Labelled>
)

/** Something to turn on or off. */
export const CheckField = ({
  label,
  help,
  checked,
  onChange,
  disabled,
}: Omit<FieldWords, "error"> & {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly disabled?: boolean
}) => {
  const id = useId()
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-describedby={help === undefined ? undefined : `${id}-said`}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-4 shrink-0 outline-focus focus-visible:outline-2"
      />
      <div className="min-w-0">
        <label htmlFor={id} className="text-body text-primary">
          {label}
        </label>
        {help === undefined ? null : (
          <p id={`${id}-said`} className="text-small text-secondary">
            {help}
          </p>
        )}
      </div>
    </div>
  )
}

/** Views under tabs, one shown at a time. */
export const Tabs = ({
  tabs,
  label,
}: {
  readonly tabs: ReadonlyArray<{ readonly label: string; readonly content: ReactNode }>
  readonly label: string
}) => {
  const [at, setAt] = useState(0)
  const id = useId()
  const current = tabs[at] ?? tabs[0]
  const move = (by: number) => {
    const next = (at + by + tabs.length) % tabs.length
    setAt(next)
    document.getElementById(`${id}-${next}`)?.focus()
  }
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label={label} className="flex gap-1 border-b border-subtle">
        {tabs.map((tab, index) => (
          <button
            key={index}
            id={`${id}-${index}`}
            type="button"
            role="tab"
            aria-selected={tab === current}
            aria-controls={`${id}-panel`}
            tabIndex={tab === current ? 0 : -1}
            onClick={() => setAt(index)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") move(1)
              if (event.key === "ArrowLeft") move(-1)
            }}
            className={cx(
              "-mb-px border-b-2 px-3 py-1.5 text-body font-medium outline-focus focus-visible:outline-2",
              tab === current
                ? "border-primary text-primary"
                : "border-transparent text-secondary hover:text-primary",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${at}`}>
        {current?.content}
      </div>
    </div>
  )
}

/** 1234.5 as « 1,234.5 ». */
export const formatNumber = (value: number, digits = 2): string =>
  new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value)

/** An ISO date or a moment in milliseconds as « 22 Dec 2026 »; what it was given if it is not one. */
export const formatDate = (value: string | number): string => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date)
}
