import { type LinkSource, MENTION_PREFIX, type TargetLook } from "./plugin.ts"
import type { Contributed } from "./slots.tsx"

/** A kind a text may link to, with the words that lead to it (`TargetLook.link`). */
export interface Linkable {
  readonly kind: string
  readonly plugin: string
  /** Its listed word: `@<prefix>/`. */
  readonly prefix: string
  /** Every word that leads to it, its prefix first. */
  readonly words: ReadonlyArray<string>
  readonly source: LinkSource
}

/**
 * The kinds a text may link to, in the order of the plugins: each word once, the first plugin
 * that gives it keeps it, a prefix before any alias; a word that is not one (`MENTION_PREFIX`) is
 * left out, and so is a kind whose prefix is taken. Pure.
 */
export const linkablesOf = (
  looks: ReadonlyMap<string, Contributed<TargetLook>>,
): ReadonlyArray<Linkable> => {
  const taken = new Set<string>()
  const kept: Array<{
    readonly kind: string
    readonly plugin: string
    readonly source: LinkSource
  }> = []
  for (const [kind, { plugin, value }] of looks) {
    const source = value.link
    if (source === undefined || !MENTION_PREFIX.test(source.prefix) || taken.has(source.prefix)) {
      continue
    }
    taken.add(source.prefix)
    kept.push({ kind, plugin, source })
  }
  return kept.map(({ kind, plugin, source }) => {
    const words = [source.prefix]
    for (const alias of source.aliases ?? []) {
      if (!MENTION_PREFIX.test(alias) || taken.has(alias)) continue
      taken.add(alias)
      words.push(alias)
    }
    return { kind, plugin, prefix: source.prefix, words, source }
  })
}
