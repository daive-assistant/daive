import { Schema } from "effect"

/** The declarations of a package a view imports, for its editor. */
export const PackageTypes = Schema.Struct({
  name: Schema.String,
  /**
   * Its declaration files, those of the packages they need, and what TypeScript reads of each
   * `package.json`: `path` from a `node_modules` folder. Empty when it has none, or too many.
   */
  files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
})
export type PackageTypes = typeof PackageTypes.Type

const IMPORT = /\b(?:from|import)\s*\(?\s*(["'])([^"'\n]+)\1/g

/**
 * The packages the code `texts` names in its imports, sorted: `@scope/flow/dist/style.css` is of
 * `@scope/flow`. Read from the text as I type it, so any of them may be half a name.
 */
export const importedPackages = (texts: ReadonlyArray<string>): ReadonlyArray<string> => {
  const names = new Set<string>()
  for (const text of texts) {
    for (const [, , specifier = ""] of text.matchAll(IMPORT)) {
      const name = specifier
        .split("/")
        .slice(0, specifier.startsWith("@") ? 2 : 1)
        .join("/")
      if (/^(?:@[\w.~-]+\/)?[\w~-][\w.~-]*$/.test(name)) names.add(name)
    }
  }
  return [...names].toSorted()
}
