import {
  type ConditionType,
  type FilterGrammar,
  type FilterNode,
  filterMatches,
  type ParsedFilter,
  parseFilter,
  printFilter,
  type SubjectValue,
} from "@daive/sdk/contracts"
import type { GROUPS, NotionPage, PropertyValue } from "./model.ts"

/**
 * The filter of a list of pages (`status:doing AND NOT person:me`): the core's language of
 * conditions on what a page shows. Pure, read by the server (which rows a list holds, what
 * `list_rows` gives) and by the web (the field above the list).
 */

/** The fields a condition reads, in the order the editor offers them. */
export const FILTER_FIELDS = ["status", "person", "property", "title", "key"] as const
export type FilterField = (typeof FILTER_FIELDS)[number]

const FIELD_TYPES: Readonly<Record<FilterField, ConditionType>> = {
  /** The name of the status, or its group (`todo`, `doing`, `done`). */
  status: "label",
  person: "person",
  /** A part of any property the list shows. */
  property: "contains",
  title: "contains",
  key: "contains",
}

/** The fields of a page's filters, for the core's parser, matcher and editor. */
export const PAGE_FILTER: FilterGrammar = {
  fields: FILTER_FIELDS.map((name) => ({ name, type: FIELD_TYPES[name] })),
}

/** The words that join conditions: a text that holds one is a filter, not a search. */
const KEYWORDS: ReadonlySet<string> = new Set(["and", "or", "not"])

/** Whether `text` is words to look for, not conditions. */
const isSearch = (text: string): boolean =>
  !/[:<>()]/.test(text) && text.split(/\s+/).every((word) => !KEYWORDS.has(word.toLowerCase()))

/**
 * The filter of the field above the list: words alone (`csv`, `export csv`) look in the title and
 * the key; anything else is read as conditions, or says why not. Empty keeps everything.
 */
export const filterOf = (text: string): ParsedFilter => {
  const value = text.trim().replace(/\s+/g, " ")
  if (value === "" || !isSearch(value)) return parseFilter(PAGE_FILTER, text)
  return {
    _tag: "Ok",
    filter: {
      _tag: "Group",
      op: "or",
      not: false,
      items: (["title", "key"] as const).map((field) => ({
        _tag: "Condition" as const,
        field,
        op: "is" as const,
        value,
        not: false,
      })),
    },
  }
}

/** The text of a filter, as the field shows it. */
export const printPageFilter = (filter: FilterNode): string => printFilter(PAGE_FILTER, filter)

/** The words of a value, one by one; the ids a relation names are none. */
export const wordsOf = (value: PropertyValue): ReadonlyArray<string> => {
  switch (value._tag) {
    case "Text":
    case "Other":
      return value.text === "" ? [] : [value.text]
    case "Number":
      return value.number === null ? [] : [String(value.number)]
    case "Options":
      return value.options
    case "Status":
      return value.name === null ? [] : [value.name]
    case "Date":
      return [value.start, value.end].filter((one) => one !== null)
    case "People":
      return value.people.map((person) => person.name)
    case "Checkbox":
    case "Relation":
      return []
  }
}

const fieldsOfPage = (page: NotionPage): Readonly<Record<FilterField, SubjectValue>> => ({
  status: [page.status, page.group].filter((one) => one !== null),
  person: page.person,
  property: Object.values(page.properties).flatMap(wordsOf),
  title: page.title,
  key: page.key,
})

/** Whether a page passes `filter`; `me` is my name in Notion, for `person:me`. */
export const pageMatches = (filter: FilterNode, page: NotionPage, me: string | null): boolean =>
  filterMatches(PAGE_FILTER, filter, fieldsOfPage(page), me)

/** The groups in the order a list shows them: what is under way first. */
export const LISTED_GROUPS: ReadonlyArray<(typeof GROUPS)[number]> = ["doing", "todo", "done"]
