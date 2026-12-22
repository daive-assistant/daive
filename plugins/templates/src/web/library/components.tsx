import {
  actionIconEntry,
  Banner,
  BarChart as ChartOfBars,
  LineChart as ChartOfLines,
  DonutChart as ChartOfParts,
  Checkbox,
  CodeBlock as CodeOfDaive,
  Combobox,
  DateField as DateInput,
  Dialog as DialogOfDaive,
  Diff as DiffOfDaive,
  Disclosure as DisclosureOfDaive,
  diffHunks,
  EmptyState,
  Field,
  Input,
  parsePatch,
  Select,
  Switch,
  TabPanel,
  Tabs as TabsOfDaive,
  Textarea,
  type Tone,
  Badge as UiBadge,
  Button as UiButton,
  Card as UiCard,
  Tooltip as UiTooltip,
} from "@daive/sdk/ui"
import { Markdown as MarkdownOfDaive } from "@daive/sdk/ui/content"
import {
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
  useMemo,
  useState,
} from "react"

/**
 * The ready components of a template (`@daive/templates`): the SDK's own wherever it has one, with
 * the fewer props a view needs, and the few that only a view has (its page, a board). Their props
 * are what templates already written hold to: what the SDK changes stays behind them. They hold no
 * data and reach nothing; the bundler keeps the ones a template uses. What each takes is written
 * for Claude and for the editor in `shared/library.ts`; a test holds the two together.
 */

export type { Tone }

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
  <UiCard className={className}>
    {title === undefined ? null : (
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="min-w-0 text-heading text-primary">{title}</h3>
        {aside}
      </div>
    )}
    {children}
  </UiCard>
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

/** An icon by its name (`git-branch`); nothing for a name there is not. Words go beside it. */
export const Icon = ({
  name,
  className = "size-4 shrink-0",
}: {
  readonly name: string
  readonly className?: string
}) => {
  const Drawn = actionIconEntry(name)?.icon
  return Drawn === undefined ? null : <Drawn aria-hidden className={className} />
}

/** `icon` (an `Icon`) as the SDK's components take one: a component, which they size. */
const useIcon = (icon: ReactNode) =>
  useMemo(
    () =>
      icon === undefined || icon === null || icon === false
        ? undefined
        : ({ className }: { readonly className?: string }) => (
            <span aria-hidden className={cx("inline-flex [&>svg]:size-full", className)}>
              {icon}
            </span>
          ),
    [icon],
  )

/** A word with a tone: never the color alone. */
export const Badge = ({
  tone = "neutral",
  icon,
  children,
}: {
  readonly tone?: Tone
  readonly icon?: ReactNode
  readonly children?: ReactNode
}) => (
  <UiBadge tone={tone} icon={useIcon(icon)}>
    {children}
  </UiBadge>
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
  <Banner tone={tone}>
    {title === undefined ? null : <p className="font-semibold">{title}</p>}
    {children}
  </Banner>
)

/** What stands where there is nothing. */
export const Empty = ({
  title,
  icon,
  children,
}: {
  readonly title: ReactNode
  readonly icon?: ReactNode
  readonly children?: ReactNode
}) => <EmptyState title={title} description={children} icon={useIcon(icon)} />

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

/** A chart's height, px, when the view gives none: a frame has no height of its own to fill. */
const CHART_HEIGHT = 240

interface ChartProps {
  /** What it shows, for who does not see it. */
  readonly label: string
  readonly height?: number
  /** Writes a value. */
  readonly format?: (value: number) => string
}

interface SeriesProps extends ChartProps {
  /** The name of each series. */
  readonly series: ReadonlyArray<string>
  /** Along the axis: a label, and one value per series (`null`: none). */
  readonly points: ReadonlyArray<{
    readonly x: string
    readonly values: ReadonlyArray<number | null>
  }>
}

const seriesOf = ({ label, series, points, height = CHART_HEIGHT, format }: SeriesProps) => ({
  ariaLabel: label,
  series: series.map((name, index) => ({ key: String(index), label: name })),
  points,
  height,
  formatValue: format,
})

/** How values change along an axis (days, versions), a line per series. */
export const LineChart = ({ area, ...chart }: SeriesProps & { readonly area?: boolean }) => (
  <ChartOfLines {...seriesOf(chart)} area={area} />
)

/** Bars by category, a color per series. */
export const BarChart = ({
  stacked,
  horizontal,
  ...chart
}: SeriesProps & { readonly stacked?: boolean; readonly horizontal?: boolean }) => (
  <ChartOfBars {...seriesOf(chart)} stacked={stacked} horizontal={horizontal} />
)

/** The parts of a whole, with its total. */
export const DonutChart = ({
  label,
  parts,
  height = CHART_HEIGHT,
  format,
}: ChartProps & {
  readonly parts: ReadonlyArray<{ readonly label: string; readonly value: number }>
}) => <ChartOfParts ariaLabel={label} slices={parts} height={height} formatValue={format} />

/** A text written in Markdown (a description, what Claude wrote). */
export const Markdown = ({ source }: { readonly source: string }) => (
  <MarkdownOfDaive source={source} />
)

/** Code, colored, with a button that copies it. */
export const CodeBlock = ({
  code,
  language,
  filename,
  lineNumbers,
  firstLine,
  maxLines,
  wrap,
}: {
  readonly code: string
  readonly language?: string
  readonly filename?: string
  readonly lineNumbers?: boolean
  readonly firstLine?: number
  readonly maxLines?: number
  readonly wrap?: boolean
}) => (
  <CodeOfDaive
    code={code}
    language={language}
    filename={filename}
    lineNumbers={lineNumbers}
    firstLine={firstLine}
    maxLines={maxLines}
    wrap={wrap}
  />
)

/** What changed in a file: from a unified diff (`patch`), or between two texts. */
export const Diff = ({
  patch,
  before = "",
  after = "",
  path,
  split = false,
  wrap,
  maxLines,
}: {
  readonly patch?: string
  readonly before?: string
  readonly after?: string
  readonly path?: string
  readonly split?: boolean
  readonly wrap?: boolean
  readonly maxLines?: number
}) => {
  const hunks = useMemo(
    () => (patch === undefined ? diffHunks(before, after) : parsePatch(patch)),
    [patch, before, after],
  )
  return (
    <DiffOfDaive
      hunks={hunks}
      path={path}
      mode={split ? "split" : "unified"}
      wrap={wrap}
      maxLines={maxLines}
    />
  )
}

/** Something folded away under its title. */
export const Disclosure = ({
  title,
  meta,
  defaultOpen,
  children,
}: {
  readonly title: ReactNode
  readonly meta?: ReactNode
  readonly defaultOpen?: boolean
  readonly children?: ReactNode
}) => (
  <DisclosureOfDaive title={title} meta={meta} defaultOpen={defaultOpen}>
    {children}
  </DisclosureOfDaive>
)

/** A short hint over one element: never the only place of something that matters. */
export const Tooltip = ({
  content,
  children,
}: {
  readonly content: ReactNode
  readonly children: ReactElement
}) => <UiTooltip content={content}>{children}</UiTooltip>

/** A box over the view, until it is closed. */
export const Dialog = ({
  open,
  onClose,
  title,
  description,
  footer,
  children,
}: {
  readonly open: boolean
  readonly onClose: () => void
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly footer?: ReactNode
  readonly children?: ReactNode
}) => (
  <DialogOfDaive
    open={open}
    onOpenChange={(next) => {
      if (!next) onClose()
    }}
    title={title}
    description={description}
    footer={footer}
  >
    {children}
  </DialogOfDaive>
)

/** A button for what the view itself does (sort, unfold), or, `primary`, what a form ends with. */
export const Button = ({
  children,
  pressed,
  primary = false,
  danger = false,
  icon,
  className: _,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly pressed?: boolean
  readonly primary?: boolean
  readonly danger?: boolean
  readonly icon?: ReactNode
}) => (
  <UiButton
    {...rest}
    size="sm"
    variant={primary ? "primary" : danger ? "danger" : "secondary"}
    icon={useIcon(icon)}
    aria-pressed={pressed}
    className="aria-pressed:bg-selected"
  >
    {children}
  </UiButton>
)

/** What a field of a form is called, what helps to fill it in, and what is wrong with it. */
interface FieldWords {
  readonly label: ReactNode
  readonly help?: ReactNode
  readonly error?: ReactNode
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
  <Field {...words}>
    {({ id, describedBy, invalid }) => {
      const shared = {
        id,
        "aria-describedby": describedBy,
        invalid,
        value,
        placeholder,
        disabled,
      }
      return multiline ? (
        <Textarea {...shared} rows={5} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input {...shared} type="text" onChange={(event) => onChange(event.target.value)} />
      )
    }}
  </Field>
)

interface Option {
  readonly value: string
  readonly label: string
}

/** One value among several. */
export const SelectField = ({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  ...words
}: FieldWords & {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly options: ReadonlyArray<Option>
  readonly placeholder?: string
  readonly disabled?: boolean
}) => {
  // By rank: a view may offer "" (none), which the SDK's list does not take as a value.
  const at = options.findIndex((one) => one.value === value)
  return (
    <Field {...words}>
      {({ id, describedBy, invalid }) => (
        <Select
          // It keeps the last value it was given: none again is a list anew.
          key={at === -1 ? "none" : "one"}
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          value={at === -1 ? null : String(at)}
          onChange={(rank) => {
            const picked = options[Number(rank)]
            if (picked !== undefined) onChange(picked.value)
          }}
          options={options.map((one, rank) => ({ value: String(rank), label: one.label }))}
          placeholder={placeholder}
          disabled={disabled}
          className="w-full"
        />
      )}
    </Field>
  )
}

interface ManyOption extends Option {
  readonly description?: ReactNode
}

/** One value among many, found by typing; `null` for none. */
export const ComboboxField = ({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  ...words
}: FieldWords & {
  readonly value: string | null
  readonly onChange: (value: string | null) => void
  readonly options: ReadonlyArray<ManyOption>
  readonly placeholder?: string
  readonly disabled?: boolean
}) => (
  <Field {...words}>
    {({ id, describedBy, invalid }) => (
      <Combobox
        id={id}
        aria-describedby={describedBy}
        invalid={invalid}
        value={value}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        disabled={disabled}
      />
    )}
  </Field>
)

/** Several values among many, found by typing. */
export const MultiComboboxField = ({
  values,
  onChange,
  options,
  placeholder,
  disabled,
  ...words
}: FieldWords & {
  readonly values: ReadonlyArray<string>
  readonly onChange: (values: ReadonlyArray<string>) => void
  readonly options: ReadonlyArray<ManyOption>
  readonly placeholder?: string
  readonly disabled?: boolean
}) => (
  <Field {...words}>
    {({ id, describedBy, invalid }) => (
      <Combobox
        multiple
        id={id}
        aria-describedby={describedBy}
        invalid={invalid}
        value={values}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        disabled={disabled}
      />
    )}
  </Field>
)

/** A day, `YYYY-MM-DD`; `null` for none. */
export const DateField = ({
  value,
  onChange,
  disabled,
  ...words
}: FieldWords & {
  readonly value: string | null
  readonly onChange: (value: string | null) => void
  readonly disabled?: boolean
}) => (
  <Field {...words}>
    {({ id, describedBy, invalid }) => (
      <DateInput
        id={id}
        aria-describedby={describedBy}
        invalid={invalid}
        value={value}
        onChange={onChange}
        disabled={disabled}
      />
    )}
  </Field>
)

interface OnOffProps extends Omit<FieldWords, "error"> {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly disabled?: boolean
}

/** A box to tick: one of several, or something to agree to. */
export const CheckField = ({ label, help, checked, onChange, disabled }: OnOffProps) => (
  <Checkbox
    label={label}
    description={help}
    checked={checked}
    onChange={onChange}
    disabled={disabled}
  />
)

/** A switch: something on or off. */
export const SwitchField = ({ label, help, checked, onChange, disabled }: OnOffProps) => (
  <Switch
    label={label}
    description={help}
    checked={checked}
    onChange={onChange}
    disabled={disabled}
  />
)

/** Views under tabs, one shown at a time. */
export const Tabs = ({
  tabs,
  label,
}: {
  readonly tabs: ReadonlyArray<{ readonly label: string; readonly content: ReactNode }>
  readonly label: string
}) => {
  const [picked, setPicked] = useState(0)
  // By rank: two tabs may have one label. Fewer tabs than before show the first.
  const at = picked < tabs.length ? picked : 0
  return (
    <TabsOfDaive
      aria-label={label}
      value={String(at)}
      onChange={(value) => setPicked(Number(value))}
      items={tabs.map((tab, index) => ({ value: String(index), label: tab.label }))}
    >
      {tabs.map((tab, index) => (
        <TabPanel key={index} value={String(index)}>
          {tab.content}
        </TabPanel>
      ))}
    </TabsOfDaive>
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
