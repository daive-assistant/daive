/**
 * The frame's side of `shared/bridge.ts`: what the page sends, checked without a library (all this
 * goes in every compiled template). Pure.
 */

const BRIDGE = "daive-template"

/** Values by name, as they came: plain JSON. */
export type Values = Readonly<Record<string, unknown>>

export interface Show {
  readonly inputs: Values
  readonly data: Values
  /** `auto`: the reader's system says (an exported file). */
  readonly theme: "light" | "dark" | "auto"
}

const isRecord = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** What the page asks to show; `null` for anything else. */
export const showOf = (message: unknown): Show | null => {
  if (!isRecord(message) || message.daive !== BRIDGE || message.type !== "show") return null
  const { inputs, data, theme } = message
  if (!isRecord(inputs) || !isRecord(data)) return null
  if (theme !== "light" && theme !== "dark") return null
  return { inputs, data, theme }
}

/** What an exported file holds, from its text; `null` when it does not read. */
export const bootOf = (text: string): Show | null => {
  try {
    const read: unknown = JSON.parse(text)
    return isRecord(read) && isRecord(read.inputs) && isRecord(read.data)
      ? { inputs: read.inputs, data: read.data, theme: "auto" }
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

/** `told` as the page reads it. */
export const messageOf = (told: Told): Readonly<Record<string, unknown>> =>
  told.type === "failed" && told.message !== null
    ? { daive: BRIDGE, ...told, message: told.message.slice(0, 2_000) }
    : { daive: BRIDGE, ...told }
