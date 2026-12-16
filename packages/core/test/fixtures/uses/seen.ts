import { Context } from "effect"

/** What `provider` gives: one word. */
export class Word extends Context.Service<Word, { readonly word: string }>()("@daive/test/Word") {}

/** Each time `consumer` loads: the word it found, `null` when `provider` did not run. */
export const seen: Array<string | null> = []
