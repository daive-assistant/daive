/**
 * What the code of a template may import, written once for its two readers: the editor completes and
 * checks with it, and Claude reads it. `test/library.test.ts` holds it to what the library
 * (`web/library`) really gives.
 */

/** The library's module, as a template imports it. */
export const LIBRARY_MODULE = "@daive/templates"

/** The names `Icon` takes: the SDK's icons, which this side does not import. */
export const ICON_NAMES: ReadonlyArray<string> = `
play circle-play fast-forward skip-forward step-forward repeat rotate-cw rotate-ccw refresh-cw
power circle-pause circle-stop timer zap rocket send send-horizontal mouse-pointer-click hand
workflow infinity shuffle git-branch git-branch-plus git-merge git-pull-request
git-pull-request-arrow git-pull-request-draft git-pull-request-closed git-pull-request-create
git-commit-horizontal git-compare git-compare-arrows git-fork git-graph code-xml code braces
brackets terminal square-terminal file-code file-diff diff binary variable square-function regex
parentheses hash cpu component puzzle blocks layers boxes package package-plus package-check
container webhook plug plug-zap unplug cable eye eye-off scan-eye scan-search search
search-check search-code zoom-in glasses check check-check circle-check square-check-big
badge-check thumbs-up thumbs-down stamp signature highlighter file-check list-checks
clipboard-check clipboard-list award circle-x ban bug bug-play bug-off flask-conical flask-round
test-tube test-tubes microscope stethoscope heart-pulse activity pill bandage crosshair scan
scan-line radar siren traffic-cone construction life-buoy logs wrench hammer pickaxe axe drill
shovel anvil hard-hat paint-roller brush-cleaning settings settings-2 cog sliders-horizontal
toggle-right trash-2 scissors magnet ruler recycle upload download cloud cloud-upload
cloud-download cloud-cog server server-cog server-crash hard-drive network globe earth router
wifi satellite radio-tower truck ship plane-takeoff plane-landing anchor archive archive-restore
box package-open tag tags milestone signpost flag flag-triangle-right sparkles sparkle
wand-sparkles wand bot bot-message-square brain brain-circuit brain-cog lightbulb atom orbit dna
telescope graduation-cap shapes dices gem crown ghost biceps-flexed message-square
message-circle messages-square message-square-text message-square-plus message-square-reply
message-square-quote message-square-more message-square-warning reply reply-all forward mail
mail-open mail-check inbox megaphone bell bell-ring bell-plus bell-off phone video mic
headphones rss share share-2 quote speech languages smile handshake at-sign user user-plus
user-check user-cog user-search users users-round contact id-card person-standing
heart-handshake hand-heart baby file file-text file-plus file-pen file-search file-input
file-output files file-stack file-json folder folder-open folder-plus folder-git-2 folder-tree
folder-search book book-open book-marked notebook-pen notebook-text scroll-text newspaper
sticky-note pencil pencil-line pen-line eraser type heading list list-ordered list-todo
clipboard clipboard-copy copy paperclip link bookmark library presentation printer database
database-zap database-backup table sheet chart-column chart-bar chart-line chart-pie chart-area
chart-spline chart-scatter chart-network chart-gantt trending-up trending-down gauge calculator
sigma percent funnel list-filter arrow-down-wide-narrow layout-dashboard layout-grid kanban
calendar calendar-check calendar-clock calendar-plus calendar-days clock alarm-clock hourglass
history circle-dashed circle-dot target goal map map-pin compass route briefcase square-kanban
arrow-right arrow-left arrow-up arrow-down arrow-up-right arrow-right-left arrow-up-down
arrow-big-up arrow-big-right chevrons-right chevrons-up move corner-down-right undo-2 redo-2
iteration-cw split merge waypoints external-link log-in log-out import circle-arrow-right
arrow-right-to-line expand shrink maximize-2 info circle-help circle-alert triangle-alert
octagon-alert octagon-x circle-slash circle-minus circle-plus plus x badge badge-alert
badge-info loader loader-circle heart heart-crack flame shield shield-check shield-alert
shield-x shield-plus shield-half lock lock-open lock-keyhole key key-round fingerprint scan-face
user-lock file-lock vault star gift coffee pizza cake party-popper trophy medal diamond umbrella
camera image palette paintbrush pipette music gamepad-2 ticket house building-2 store
shopping-cart wallet credit-card coins piggy-bank scale bike car plane armchair bed dumbbell sun
moon sunrise sunset cloud-rain cloud-lightning snowflake wind rainbow thermometer droplet waves
mountain tree-pine trees leaf sprout flower clover cherry apple bird fish cat dog rabbit turtle
snail squirrel feather paw-print shell
`
  .trim()
  .split(/\s+/)

/** The declarations of `@daive/templates`. */
export const LIBRARY_TYPES = `import type { ReactElement, ReactNode } from "react"

/** Why a form cannot give its outputs: a sentence, a short name for it, and any JSON that goes with it. */
export interface FormError {
  readonly message: string
  readonly code?: string
  readonly details?: unknown
}

/** What a view gets: the values of its inputs, and its data, by name. Name their types: \`TemplateProps<{ limit: number }, { items: Item[] }>\`; a form names its outputs third. */
export interface TemplateProps<
  Inputs = Readonly<Record<string, unknown>>,
  Data = Readonly<Record<string, unknown>>,
  Outputs = Readonly<Record<string, unknown>>,
> {
  readonly inputs: Inputs
  readonly data: Data
  /** A form ends well: the outputs its \`template.json\` declares, by name. Only from what the person does (a click). */
  readonly onSuccess: (outputs: Outputs) => void
  /** A form cannot go on: its run fails with this. Only from what the person does (a click). */
  readonly onError: (error: string | FormError) => void
  /**
   * Runs the script of the page again; its outputs replace \`data\` once it ends well, and the view stays as it is meanwhile. \`force\`: the script is told to use nothing it kept from before (\`pageRun.force\` of "daive:core"). One run at a time: called while one runs, it does nothing. A timer may call it: while the page is not visible, it waits until it is. The same function at each render.
   * Absent wherever there is nothing to run again: a form, a view shown in a conversation or on a sample, an exported file. Hide its button then.
   */
  readonly refresh?: (options?: { readonly force?: boolean }) => void
  /** The script runs again, and \`data\` is still the one from before. Given with \`refresh\`. */
  readonly refreshing?: boolean
  /** When \`data\` was made, in milliseconds since 1970. Given with \`refresh\`. */
  readonly refreshedAt?: number | null
  /** Why the last refresh failed (\`data\` is then the one from before), or null. Given with \`refresh\`. */
  readonly refreshError?: string | null
}

export type Tone = "neutral" | "working" | "waiting" | "warning" | "success" | "danger" | "info"

/** The whole view: its title, a line under it, what stands on the right, then its parts. */
export declare const Page: (props: { title?: ReactNode; description?: ReactNode; aside?: ReactNode; children?: ReactNode }) => ReactNode
/** A part of the view under a heading. */
export declare const Section: (props: { title: ReactNode; aside?: ReactNode; children?: ReactNode }) => ReactNode
/** A raised box. */
export declare const Card: (props: { title?: ReactNode; aside?: ReactNode; className?: string; children?: ReactNode }) => ReactNode
/** Cards or numbers side by side, as many as fit; \`min\`: the least width of one, px (200). */
export declare const Grid: (props: { min?: number; children?: ReactNode }) => ReactNode
/** One number, what it counts, and a word about it. */
export declare const Stat: (props: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: Tone }) => ReactNode
export type IconName = ${ICON_NAMES.map((name) => `"${name}"`).join(" | ")}
/** An icon by its name, 16 px; words go beside it. Also what \`icon\` takes: \`icon={<Icon name="rocket" />}\`. */
export declare const Icon: (props: { name: IconName; className?: string }) => ReactNode
/** A word with a tone. */
export declare const Badge: (props: { tone?: Tone; icon?: ReactNode; children?: ReactNode }) => ReactNode
/** A box that says something: its tone, a title, a sentence. */
export declare const Note: (props: { tone?: Tone; title?: ReactNode; children?: ReactNode }) => ReactNode
/** What stands where there is nothing. */
export declare const Empty: (props: { title: ReactNode; icon?: ReactNode; children?: ReactNode }) => ReactNode
/** Columns side by side, each a \`Column\` with its cards. */
export declare const Board: (props: { children?: ReactNode }) => ReactNode
export declare const Column: (props: { title: ReactNode; count?: number; tone?: Tone; children?: ReactNode }) => ReactNode
/** Rows under one another, each a \`Row\`. */
export declare const List: (props: { children?: ReactNode }) => ReactNode
export declare const Row: (props: { title: ReactNode; detail?: ReactNode; aside?: ReactNode }) => ReactNode
export interface TableColumn<Row> {
  readonly label: ReactNode
  readonly cell: (row: Row) => ReactNode
  /** Numbers: on the right, their digits aligned. */
  readonly number?: boolean
}
export declare const Table: <Row>(props: { columns: ReadonlyArray<TableColumn<Row>>; rows: ReadonlyArray<Row>; empty?: ReactNode }) => ReactNode
/** How far along something is, from 0 to 1. */
export declare const Progress: (props: { value: number; label: string; tone?: Tone }) => ReactNode
export interface BarItem {
  readonly label: string
  readonly value: number
  /** Written beside the bar; the value without it. */
  readonly text?: string
}
/** Horizontal bars, the longest full: how values compare. */
export declare const Bars: (props: { items: ReadonlyArray<BarItem>; label: string }) => ReactNode
export interface ChartPoint {
  readonly x: string
  /** One per series, in their order; \`null\`: none. */
  readonly values: ReadonlyArray<number | null>
}
/** How values change along an axis (days, versions), a line per series. \`label\`: what it shows; \`height\`: px (240). */
export declare const LineChart: (props: { label: string; series: ReadonlyArray<string>; points: ReadonlyArray<ChartPoint>; area?: boolean; height?: number; format?: (value: number) => string }) => ReactNode
/** Bars by category, side by side or \`stacked\`; \`horizontal\` for long labels. */
export declare const BarChart: (props: { label: string; series: ReadonlyArray<string>; points: ReadonlyArray<ChartPoint>; stacked?: boolean; horizontal?: boolean; height?: number; format?: (value: number) => string }) => ReactNode
/** The parts of a whole, with its total. */
export declare const DonutChart: (props: { label: string; parts: ReadonlyArray<{ label: string; value: number }>; height?: number; format?: (value: number) => string }) => ReactNode
/** A text written in Markdown. */
export declare const Markdown: (props: { source: string }) => ReactNode
/** Code with a button that copies it, colored for sh, TypeScript, Python and JSON. \`maxLines\`: folds after them. */
export declare const CodeBlock: (props: { code: string; language?: string; filename?: string; lineNumbers?: boolean; firstLine?: number; maxLines?: number; wrap?: boolean }) => ReactNode
/** What changed in a file: a unified diff (\`patch\`, with its @@ lines), or two texts (\`before\`, \`after\`). \`split\`: side by side when there is room. */
export declare const Diff: (props: { patch?: string; before?: string; after?: string; path?: string; split?: boolean; wrap?: boolean; maxLines?: number }) => ReactNode
/** Something folded away under its title. */
export declare const Disclosure: (props: { title: ReactNode; meta?: ReactNode; defaultOpen?: boolean; children?: ReactNode }) => ReactNode
/** A short hint over one element (a Button, an HTML element): never the only place of something that matters. */
export declare const Tooltip: (props: { content: ReactNode; children: ReactElement }) => ReactNode
/** A box over the view while \`open\`; \`footer\`: its buttons. */
export declare const Dialog: (props: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; footer?: ReactNode; children?: ReactNode }) => ReactNode
/** A button for what the view itself does (sort, unfold); \`primary\`: what a form ends with. */
export declare const Button: (props: { onClick?: () => void; pressed?: boolean; primary?: boolean; danger?: boolean; icon?: ReactNode; disabled?: boolean; children?: ReactNode }) => ReactNode
/** A text to type, on one line or several. \`error\` takes the place of \`help\`. */
export declare const TextField: (props: { label: ReactNode; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** One value among several. */
export declare const SelectField: (props: { label: ReactNode; value: string; onChange: (value: string) => void; options: ReadonlyArray<{ value: string; label: string }>; placeholder?: string; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
export interface ManyOption {
  readonly value: string
  readonly label: string
  readonly description?: ReactNode
}
/** One value among many, found by typing; \`null\`: none. */
export declare const ComboboxField: (props: { label: ReactNode; value: string | null; onChange: (value: string | null) => void; options: ReadonlyArray<ManyOption>; placeholder?: string; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** Several values among many, found by typing. */
export declare const MultiComboboxField: (props: { label: ReactNode; values: ReadonlyArray<string>; onChange: (values: ReadonlyArray<string>) => void; options: ReadonlyArray<ManyOption>; placeholder?: string; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** A day, "2026-12-22"; \`null\`: none. */
export declare const DateField: (props: { label: ReactNode; value: string | null; onChange: (value: string | null) => void; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** A box to tick: one of several, or something to agree to. */
export declare const CheckField: (props: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; help?: ReactNode; disabled?: boolean }) => ReactNode
/** A switch: something on or off (a feature, an option). */
export declare const SwitchField: (props: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; help?: ReactNode; disabled?: boolean }) => ReactNode
/** Views under tabs, one shown at a time. */
export declare const Tabs: (props: { tabs: ReadonlyArray<{ label: string; content: ReactNode }>; label: string }) => ReactNode
/** 1234.5 as "1,234.5". */
export declare const formatNumber: (value: number, digits?: number) => string
/** An ISO date, or a moment in milliseconds, as "22 Dec 2026". */
export declare const formatDate: (value: string | number) => string
`

/**
 * What the declarations of packages name of React's, beside what a view does: enough for their own
 * props to complete and be checked. What a component takes of an HTML element is of any type.
 */
const FOR_PACKAGES = `export type FC<P = {}> = (props: P) => ReactNode
export type FunctionComponent<P = {}> = (props: P) => ReactNode
export type NamedExoticComponent<P = {}> = (props: P) => ReactNode
export type ForwardRefExoticComponent<P = {}> = (props: P) => ReactNode
export type MemoExoticComponent<T> = T
export type PropsWithChildren<P = {}> = P & { children?: ReactNode }
export type Ref<T> = RefObject<T | null> | ((instance: T | null) => void) | null
export interface RefAttributes<T> { ref?: Ref<T>; key?: Key | null }
export declare class Component<P = {}, S = {}> {
  constructor(props: P)
  readonly props: P
  readonly state: S
  setState(state: Partial<S> | ((previous: S, props: P) => Partial<S>)): void
  render(): ReactNode
}
${[
  "HTMLAttributes",
  "AllHTMLAttributes",
  "ButtonHTMLAttributes",
  "InputHTMLAttributes",
  "AnchorHTMLAttributes",
  "SVGAttributes",
  "SVGProps",
  "HTMLProps",
  "DOMAttributes",
]
  .map((name) => `export interface ${name}<T> { [attribute: string]: any }`)
  .join("\n")}
export interface AriaAttributes { [attribute: string]: any }`

/**
 * What the editor knows of React: the part a view uses, so that it needs no package. With it, the
 * few globals of a browser a view may use.
 */
export const REACT_TYPES = `declare global {
  const window: any
  const document: any
  const navigator: any
  const console: { log(...values: unknown[]): void; warn(...values: unknown[]): void; error(...values: unknown[]): void }
  function setTimeout(run: () => void, ms?: number): number
  function clearTimeout(id: number | undefined): void
  function setInterval(run: () => void, ms?: number): number
  function clearInterval(id: number | undefined): void
  function requestAnimationFrame(run: (at: number) => void): number
  function cancelAnimationFrame(id: number): void
}
import * as React from "react"
export { React as default }
export type Key = string | number
export interface ReactElement { readonly type: unknown; readonly props: unknown; readonly key: string | null }
export type ReactNode = ReactElement | string | number | bigint | boolean | null | undefined | Iterable<ReactNode>
export type Dispatch<A> = (value: A) => void
export type SetStateAction<S> = S | ((previous: S) => S)
export interface RefObject<T> { current: T }
export type ComponentType<P = {}> = (props: P) => ReactNode
${FOR_PACKAGES}
export type CSSProperties = { readonly [property: string]: string | number | undefined }
export declare function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>]
export declare function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, Dispatch<A>]
export declare function useMemo<T>(make: () => T, deps: ReadonlyArray<unknown>): T
export declare function useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: ReadonlyArray<unknown>): T
export declare function useEffect(effect: () => void | (() => void), deps?: ReadonlyArray<unknown>): void
export declare function useLayoutEffect(effect: () => void | (() => void), deps?: ReadonlyArray<unknown>): void
export declare function useRef<T>(initial: T): RefObject<T>
export declare function useRef<T>(initial: T | null): RefObject<T | null>
export declare function useId(): string
export declare function useDeferredValue<T>(value: T): T
export declare function memo<P>(component: (props: P) => ReactNode): (props: P) => ReactNode
export declare const Fragment: (props: { children?: ReactNode }) => ReactNode
export declare namespace JSX {
  type ElementType = string | ((props: any) => ReactNode) | (new (props: any) => Component<any, any>)
  type Element = ReactElement
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicAttributes { key?: Key | null }
  interface IntrinsicElements { [element: string]: any }
}
`

/** What JSX compiles to, for the editor. */
export const JSX_TYPES = `import type { JSX as React } from "react"
export declare const jsx: (type: unknown, props: unknown, key?: unknown) => React.Element
export declare const jsxs: typeof jsx
export declare const Fragment: unknown
export declare namespace JSX {
  type ElementType = React.ElementType
  type Element = React.Element
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicAttributes extends React.IntrinsicAttributes {}
  interface IntrinsicElements extends React.IntrinsicElements {}
}
`
