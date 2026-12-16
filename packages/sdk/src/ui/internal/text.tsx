import { isValidElement, type ReactNode, useCallback } from "react"
import { type Text, useText } from "./i18n.tsx"

/**
 * What a data-driven component accepts for its words: a `Text` as it came from the
 * server or a plugin's declaration, rendered in the reader's language, or words a page already
 * translated.
 */
export type TextOrNode = Text | ReactNode

/** A `Text` (`{ key }` or `{ literal }`), told apart from React's own objects. */
export const isText = (value: unknown): value is Text => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  if (isValidElement(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.key === "string" || typeof record.literal === "string"
}

/** Renders a `TextOrNode`: a `Text` through the registry, anything else as it is. */
export const useWords = (): ((words: TextOrNode) => ReactNode) => {
  const text = useText()
  return useCallback((words: TextOrNode) => (isText(words) ? text(words) : words), [text])
}

/** The same, for places that need a string (a placeholder, an `aria-label`). */
export const useWordsString = (): ((words: Text | string) => string) => {
  const text = useText()
  return useCallback(
    (words: Text | string) => (typeof words === "string" ? words : text(words)),
    [text],
  )
}

/** A stable key for a `Text` or a string (groups named by a `Text`). */
export const keyOfWords = (words: TextOrNode): string =>
  isText(words) ? JSON.stringify(words) : typeof words === "string" ? words : String(words)
