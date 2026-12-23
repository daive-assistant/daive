import { TEMPLATE_NAME_PATTERN } from "@daive/plugin-templates/shared"
import { InputName, Value } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The version of a page's file this plugin writes, and the only one it reads. */
export const PAGE_VERSION = 1

/** Lower case, digits and `-`: a page's name, that of its file. A view and a script take it too. */
export const PAGE_NAME_PATTERN = TEMPLATE_NAME_PATTERN

export const isPageName = (name: string): boolean => PAGE_NAME_PATTERN.test(name)

/** Where an input of the view takes its value: a field of the target, or a value I wrote. */
export const InputSource = Schema.Union([
  Schema.Struct({ field: Schema.String }),
  Schema.Struct({ value: Value }),
])
export type InputSource = typeof InputSource.Type

/**
 * A page of mine, kept in the project, in git: `<project>/pages/<name>.json`. It holds no code: it
 * joins, by their names, one of my templates (what it shows) and one of my scripts (what it does).
 * With a form, the script is launched by my answers; with a view that only shows, it gives the view
 * its data when the page opens.
 */
export const PageDocument = Schema.Struct({
  version: Schema.Literal(PAGE_VERSION),
  title: Schema.String,
  /** One sentence: what it is for. */
  description: Schema.String,
  /** A lucide icon's name, and a button color of the theme, as an action's button has. */
  icon: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  /** The template it shows, by name. Absent only in a draft, whose own view it is. */
  view: Schema.optionalKey(Schema.String),
  /**
   * What the view's inputs are given, by name. One left out takes the target's field of the same
   * name, else its default.
   */
  inputs: Schema.optionalKey(Schema.Record(InputName, InputSource)),
  /** The script, by name. Absent in a draft that writes its own, or for a view without one. */
  script: Schema.optionalKey(Schema.String),
  /**
   * What the script's inputs are given, by name: an output of the form, or an input of a view that
   * only shows. One left out takes the one of the same name.
   */
  scriptInputs: Schema.optionalKey(Schema.Record(InputName, InputName)),
  /** The kind of target it opens on, from the target's menu. Absent: it stands in the menu. */
  target: Schema.optionalKey(Schema.String),
})
export type PageDocument = typeof PageDocument.Type

/** A page to start from: everything is left to say. */
export const BLANK_PAGE: PageDocument = { version: PAGE_VERSION, title: "", description: "" }

/** The title of a page, as I wrote it: its name without one. */
export const titleOf = (name: string, document: PageDocument | null): string =>
  document?.title.trim() || name

const decode = Schema.decodeUnknownResult(Schema.fromJsonString(PageDocument))

/** `page.json` of a draft, read from its text; `null` with why when it does not read. */
export const readPage = (
  text: string | null,
): { readonly document: PageDocument | null; readonly reason: string | null } => {
  if (text === null) return { document: null, reason: "page.json is missing" }
  const read = decode(text)
  return read._tag === "Success"
    ? { document: read.success, reason: null }
    : {
        document: null,
        reason: read.failure.message.split("\n").slice(0, 3).join(" ").slice(0, 300),
      }
}

/** A page as its file holds it. */
export const pageText = (document: PageDocument): string => `${JSON.stringify(document, null, 2)}\n`
