/**
 * The frame's side of `shared/bridge.ts`: what the page sends, checked without a library (all this
 * goes in every compiled template). Pure.
 */

const BRIDGE = "daive-template"

/** Values by name, as they came: plain JSON. */
export type Values = Readonly<Record<string, unknown>>

/** How the data of a page stands, whose view may ask for it again. */
export interface Refreshing {
  readonly refreshing: boolean
  readonly at: number | null
  readonly error: string | null
}

export interface Show {
  readonly inputs: Values
  readonly data: Values
  /** `null`: nothing here reads the data again (a form, a sample, a conversation, a file). */
  readonly refresh: Refreshing | null
  /** `auto`: the reader's system says (an exported file). */
  readonly theme: "light" | "dark" | "auto"
}

const isRecord = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const refreshOf = (value: unknown): Refreshing | null =>
  isRecord(value)
    ? {
        refreshing: value.refreshing === true,
        at: typeof value.at === "number" ? value.at : null,
        error: typeof value.error === "string" ? value.error : null,
      }
    : null

/** What the page asks to show; `null` for anything else. */
export const showOf = (message: unknown): Show | null => {
  if (!isRecord(message) || message.daive !== BRIDGE || message.type !== "show") return null
  const { inputs, data, theme, refresh } = message
  if (!isRecord(inputs) || !isRecord(data)) return null
  if (theme !== "light" && theme !== "dark") return null
  return { inputs, data, theme, refresh: refreshOf(refresh) }
}

/** What an exported file holds, from its text; `null` when it does not read. */
export const bootOf = (text: string): Show | null => {
  try {
    const read: unknown = JSON.parse(text)
    return isRecord(read) && isRecord(read.inputs) && isRecord(read.data)
      ? { inputs: read.inputs, data: read.data, theme: "auto", refresh: null }
      : null
  } catch {
    return null
  }
}

/** What the frame tells the page. */
export type Told =
  | { readonly type: "ready" }
  | { readonly type: "height"; readonly height: number }
  | { readonly type: "failed"; readonly message: string | null }
  | { readonly type: "success"; readonly outputs: Values }
  | { readonly type: "error"; readonly error: FormError }
  | { readonly type: "refresh"; readonly force: boolean }

/** What a form says when it cannot give its outputs. */
export interface FormError {
  readonly message: string
  readonly code?: string
  readonly details?: unknown
}

/** `error` as `onError` takes it (a sentence, an `Error`, or a `FormError`), whole. */
export const formErrorOf = (error: unknown): FormError => {
  const { message, code, details } = isRecord(error)
    ? error
    : { message: String(error), code: undefined, details: undefined }
  const words = typeof message === "string" ? message.trim() : ""
  return {
    message: (words === "" ? "The form gave no reason." : words).slice(0, 2_000),
    ...(typeof code === "string" ? { code: code.slice(0, 100) } : {}),
    ...(details === undefined ? {} : { details }),
  }
}

/** `told` as the page reads it: plain JSON, so that nothing in it keeps it from leaving. */
export const messageOf = (told: Told): Readonly<Record<string, unknown>> =>
  told.type === "failed" && told.message !== null
    ? { daive: BRIDGE, ...told, message: told.message.slice(0, 2_000) }
    : JSON.parse(JSON.stringify({ daive: BRIDGE, ...told }))
