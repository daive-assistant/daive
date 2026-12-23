/** A call of a browser tool in a line of the conversation. Pure. */

import type { Text } from "@daive/sdk/contracts"
import { BrowserMessages } from "../../messages.ts"
import { shownUrl } from "../../shared/index.ts"

const field = (input: unknown, name: string): string => {
  const value =
    typeof input === "object" && input !== null
      ? (input as Readonly<Record<string, unknown>>)[name]
      : undefined
  return typeof value === "string" ? value : ""
}

/** The host and path of an address, without its scheme. */
const placeOfAddress = (url: string): string =>
  (shownUrl(url) || url).replace(/^https?:\/\//, "").replace(/\/$/, "")

export const openRow = (input: unknown): Text => {
  const url = field(input, "url")
  return url === ""
    ? BrowserMessages.text("tool.open")
    : BrowserMessages.text("row.open", { address: placeOfAddress(url) })
}

/** A gesture on an element, in Claude's words for it: what it says it means to do. */
export const elementRow =
  (
    row: "row.click" | "row.fill" | "row.choose",
    otherwise: "tool.click" | "tool.fill" | "tool.choose",
  ) =>
  (input: unknown): Text => {
    const element = field(input, "element")
    return element === "" ? BrowserMessages.text(otherwise) : BrowserMessages.text(row, { element })
  }

export const pressRow = (input: unknown): Text => {
  const key = field(input, "key")
  return key === ""
    ? BrowserMessages.text("tool.press")
    : BrowserMessages.text("row.press", { key })
}
