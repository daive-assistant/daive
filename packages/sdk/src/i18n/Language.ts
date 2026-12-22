import { Schema } from "effect"

/** The languages of the interface. English is the reference, and the only one today. */
export const LANGUAGES = ["en"] as const
export type Language = (typeof LANGUAGES)[number]
// Pure: a bundle that only formats (a compiled template) leaves `Schema` out.
export const Language = /* @__PURE__ */ Schema.Literals(LANGUAGES)

/** The BCP 47 locale each language formats dates, numbers and lists with. */
export const LOCALES: { readonly [L in Language]: string } = { en: "en-US" }

/**
 * The interface language for a list of preferred locales, such as `navigator.languages`: always
 * English today. The signature stays so that callers do not change when a language is added.
 */
export const detectLanguage = (_preferred: ReadonlyArray<string>): Language => "en"
