import { Schema } from "effect"
import { classified, Sensitivity } from "./Sensitivity.ts"

/**
 * The page context: what the page shows at a given moment, described by the views and components
 * on it. Computed on demand in the browser (`sdk/web`'s `readPageContext`); stored only when
 * something asks for it.
 *
 * Each part comes from an owner (`core` or a plugin's id) and says what it is (`page`,
 * `targetList`, `launch`, `session`, `dialog`, `form`…); each field carries its value and its
 * sensitivity class. A `secret` field never enters it.
 */

/** A field's value: small, flat, readable by a person and a model. */
export const PageContextValue = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.Boolean,
  Schema.Null,
  Schema.Array(Schema.String),
])
export type PageContextValue = typeof PageContextValue.Type

export const PageContextField = Schema.Struct({
  value: PageContextValue,
  sensitivity: Sensitivity,
})
export type PageContextField = typeof PageContextField.Type

export const PageContextPart = Schema.Struct({
  /** `core`, or the id of the plugin that described it. */
  owner: Schema.String.pipe(classified("technical")),
  /** What it describes: `page`, `targetList`, `launch`, `session`, `dialog`, `form`… */
  kind: Schema.String.pipe(classified("technical")),
  /** Its fields, in the order the owner gave them. */
  fields: Schema.Record(Schema.String, PageContextField),
})
export type PageContextPart = typeof PageContextPart.Type

/** The version of `PageContext`: a stored one says which it is. */
export const PAGE_CONTEXT_VERSION = 1

export const PageContext = Schema.Struct({
  version: Schema.Literal(1),
  /** The address of the page, `/sessions/abc?tab=x`: it may hold references. */
  path: Schema.String.pipe(classified("reference")),
  /** The route pattern it matched (`/sessions/:id`), `null` for none (Not found). */
  route: Schema.NullOr(Schema.String).pipe(classified("technical")),
  /** The route's title as the page shows it. */
  title: Schema.String.pipe(classified("written")),
  /** The route's own part first, then the page's, then each component's, as they mounted. */
  parts: Schema.Array(PageContextPart),
})
export type PageContext = typeof PageContext.Type

/** The most items a list field keeps (the visible rows of a list): its count says the rest. */
export const PAGE_CONTEXT_LIST_MAX = 50
/** The most characters a text field keeps. */
export const PAGE_CONTEXT_TEXT_MAX = 500

/** A field of a page context, with its class: `pageField.reference("team/api!42")`. */
export const pageField = {
  personal: (value: PageContextValue): PageContextField => ({ value, sensitivity: "personal" }),
  written: (value: PageContextValue): PageContextField => ({ value, sensitivity: "written" }),
  reference: (value: PageContextValue): PageContextField => ({ value, sensitivity: "reference" }),
  technical: (value: PageContextValue): PageContextField => ({ value, sensitivity: "technical" }),
} as const

/** Whether the page describes something beyond its route: a part of kind `page` at least. */
export const describesPage = (context: PageContext): boolean =>
  context.parts.some((part) => part.kind === "page")
