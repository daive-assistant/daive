import { defineMessages } from "../../i18n/index.ts"

/**
 * Why a text is not a filter of conditions (`filters/filter.ts`), namespace `core.filters`: the
 * editors of the views and the filters of every plugin say it under their text field.
 */
export const FiltersMessages = defineMessages("core.filters", {
  en: {
    "error.quote": "A quote is not closed.",
    "error.condition": (p: { word: string }) =>
      `“${p.word}” is not a condition: I write field:value.`,
    "error.field": (p: { field: string }) => `No field is named ${p.field}.`,
    "error.value": (p: { field: string; value: string }) =>
      `${p.value} is not a value of ${p.field}.`,
    "error.noValue": (p: { field: string }) => `${p.field} needs a value.`,
    "error.compare": (p: { field: string }) => `${p.field} only compares with a colon.`,
    "error.end": "The filter stops in the middle of a condition.",
    "error.unclosed": "A parenthesis is not closed.",
    "error.unexpected": (p: { word: string }) => `“${p.word}” is not expected here.`,
  },
})
