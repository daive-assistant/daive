/**
 * What the code of a template may import, written once for its two readers: the editor completes and
 * checks with it, and Claude reads it. `test/library.test.ts` holds it to what the library
 * (`web/library`) really gives.
 */

/** The library's module, as a template imports it. */
export const LIBRARY_MODULE = "@daive/templates"

/** The declarations of `@daive/templates`. */
export const LIBRARY_TYPES = `import type { ReactNode } from "react"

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
/** A word with a tone. */
export declare const Badge: (props: { tone?: Tone; children?: ReactNode }) => ReactNode
/** A box that says something: its tone, a title, a sentence. */
export declare const Note: (props: { tone?: Tone; title?: ReactNode; children?: ReactNode }) => ReactNode
/** What stands where there is nothing. */
export declare const Empty: (props: { title: ReactNode; children?: ReactNode }) => ReactNode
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
/** A button for what the view itself does (sort, unfold); \`primary\`: what a form ends with. */
export declare const Button: (props: { onClick?: () => void; pressed?: boolean; primary?: boolean; disabled?: boolean; children?: ReactNode }) => ReactNode
/** A text to type, on one line or several. \`error\` takes the place of \`help\`. */
export declare const TextField: (props: { label: ReactNode; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** One value among several. */
export declare const SelectField: (props: { label: ReactNode; value: string; onChange: (value: string) => void; options: ReadonlyArray<{ value: string; label: string }>; help?: ReactNode; error?: ReactNode; disabled?: boolean }) => ReactNode
/** Something to turn on or off. */
export declare const CheckField: (props: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; help?: ReactNode; disabled?: boolean }) => ReactNode
/** Views under tabs, one shown at a time. */
export declare const Tabs: (props: { tabs: ReadonlyArray<{ label: string; content: ReactNode }>; label: string }) => ReactNode
/** 1234.5 as "1,234.5". */
export declare const formatNumber: (value: number, digits?: number) => string
/** An ISO date, or a moment in milliseconds, as "22 Dec 2026". */
export declare const formatDate: (value: string | number) => string
`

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
export type Key = string | number
export interface ReactElement { readonly type: unknown; readonly props: unknown; readonly key: string | null }
export type ReactNode = ReactElement | string | number | bigint | boolean | null | undefined | Iterable<ReactNode>
export type Dispatch<A> = (value: A) => void
export type SetStateAction<S> = S | ((previous: S) => S)
export interface RefObject<T> { current: T }
export type ComponentType<P = {}> = (props: P) => ReactNode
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
  type ElementType = string | ((props: any) => ReactNode)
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
