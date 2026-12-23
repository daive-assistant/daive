import { Context, Effect, Layer, Redacted, Ref } from "effect"

/** What a known value becomes in a scrubbed text. */
export const REDACTED_MARK = "•••"

/** Values shorter than this are not scrubbed: they would hide ordinary words. */
export const REDACTED_MIN_LENGTH = 6

/** `text` with every value of `values` replaced by the mark, the longest first. Pure. */
export const scrubWith = (values: Iterable<string>, text: string): string => {
  let scrubbed = text
  const known = [...values]
    .filter((value) => value.length >= REDACTED_MIN_LENGTH)
    .sort((a, b) => b.length - a.length)
  for (const value of known) scrubbed = scrubbed.split(value).join(REDACTED_MARK)
  return scrubbed
}

/**
 * The shapes of secrets that need no vault: a URL's userinfo, what follows `Authorization:` or
 * `Bearer `, and the known token prefixes up to the next space or quote. Not `{{NAME}}`, which only
 * names a secret of the vault: hidden, a card would no longer say what I say yes to.
 */
const PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@'"]+@/gi, `$1${REDACTED_MARK}@`],
  [
    /(authorization:\s*)(?!(?:(?:basic|bearer|token)\s+)?(?:[^\s'":{}]+:)?\{\{\s*[\w-]+\s*\}\})(?:(?:basic|bearer|token)\s+)?[^\s'"]+/gi,
    `$1${REDACTED_MARK}`,
  ],
  [/(\bbearer\s+)(?!\{\{\s*[\w-]+\s*\}\})[^\s'"]+/gi, `$1${REDACTED_MARK}`],
  [/\b(?:glpat-|lin_api_|sk-ant-|ghp_|github_pat_)[^\s'"]+/g, REDACTED_MARK],
]

/** `text` with every shape of `PATTERNS` replaced by the mark. Pure. */
export const scrubPatterns = (text: string): string =>
  PATTERNS.reduce((scrubbed, [pattern, mark]) => scrubbed.replace(pattern, mark), text)

/**
 * Scrubs secret values out of text that leaves the server's hands: what a plugin keeps or shows,
 * external error messages before they become a `literal`. The vault's values are not among them: they
 * never reach the server. What it knows is what the server was given (`ClaudeSettingsRedaction`).
 */
export class Redactor extends Context.Service<
  Redactor,
  {
    readonly add: (value: Redacted.Redacted<string>) => Effect.Effect<void>
    readonly remove: (value: Redacted.Redacted<string>) => Effect.Effect<void>
    /** Each known value (6 characters or more) becomes `•••`. */
    readonly scrub: (text: string) => Effect.Effect<string>
    /**
     * `scrub` and the token shapes (`scrubPatterns`) as a plain function, with the values known
     * now: for a pure step that scrubs many texts at once.
     */
    readonly scrubber: Effect.Effect<(text: string) => string>
  }
>()("@daive/core/server/platform/Redactor") {
  static readonly layer = Layer.effect(
    Redactor,
    Effect.gen(function* () {
      // How many holders gave each value: one removed, another may still hold it.
      const known = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
      return Redactor.of({
        add: Effect.fn("platform.Redactor.add")(function* (value: Redacted.Redacted<string>) {
          yield* Ref.update(known, (held) => {
            const plain = Redacted.value(value)
            return new Map(held).set(plain, (held.get(plain) ?? 0) + 1)
          })
        }),
        remove: Effect.fn("platform.Redactor.remove")(function* (value: Redacted.Redacted<string>) {
          yield* Ref.update(known, (held) => {
            const plain = Redacted.value(value)
            const count = (held.get(plain) ?? 0) - 1
            const next = new Map(held)
            if (count > 0) next.set(plain, count)
            else next.delete(plain)
            return next
          })
        }),
        scrub: Effect.fn("platform.Redactor.scrub")(function* (text: string) {
          return scrubWith((yield* Ref.get(known)).keys(), text)
        }),
        scrubber: Effect.map(Ref.get(known), (held) => {
          const values = [...held.keys()]
          return (text: string) => scrubPatterns(scrubWith(values, text))
        }),
      })
    }),
  )
}
