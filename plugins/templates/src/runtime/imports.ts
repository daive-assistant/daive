/**
 * What a file of a template may import. A template's code is written as by someone else (a
 * `git pull`, Claude): what it names is looked for among the template's own files, given to the
 * bundler as texts, in the closed list of modules it may use, and among the packages the project
 * lists. A path that leaves the folder, an absolute one, `file:`, `data:`, `https:`, a module of
 * Node or a package the project does not list is refused with why. Pure.
 */

/** The library of ready components a template imports. */
export const LIBRARY = "@daive/templates"

/** The modules a template may import, beside its own files. */
export const ALLOWED: ReadonlyArray<string> = ["react", LIBRARY]

/** What the compiler of JSX itself imports: allowed, never proposed. */
const FROM_JSX: ReadonlyArray<string> = ["react/jsx-runtime", "react/jsx-dev-runtime"]

/** Where the code of a template is, in its folder. */
export const SOURCES = "src/"

/** What an import without its extension may mean, in this order. */
const ENDINGS = ["", ".tsx", ".ts", ".css", ".json", "/index.tsx", "/index.ts"] as const

export type Resolved =
  | { readonly _tag: "Own"; readonly path: string }
  | { readonly _tag: "Module"; readonly specifier: string }
  /** `specifier`, a module of the package `name`, for the bundler to find from the project. */
  | { readonly _tag: "Package"; readonly name: string; readonly specifier: string }
  | { readonly _tag: "Refused"; readonly message: string }

const refused = (message: string): Resolved => ({ _tag: "Refused", message })

/** `specifier` from the folder of `importer`, as a path of the template; `null` when it leaves it. */
const joined = (importer: string, specifier: string): string | null => {
  const parts = importer.split("/").slice(0, -1)
  for (const part of specifier.split("/")) {
    if (part === "" || part === ".") continue
    if (part !== "..") parts.push(part)
    else if (parts.pop() === undefined) return null
  }
  return parts.join("/")
}

/** A package, then maybe a path in it: each part a plain name, so that none leaves its folder. */
const PACKAGE = /^((?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*)(?:\/[\w@~+-][\w.@~+-]*)*$/

/**
 * What `specifier` means in the file `importer` of a template holding the files `paths`, in a
 * project which lists `packages`.
 */
export const resolveImport = (
  paths: ReadonlySet<string>,
  packages: ReadonlySet<string>,
  importer: string,
  specifier: string,
): Resolved => {
  if (ALLOWED.includes(specifier) || FROM_JSX.includes(specifier)) {
    return { _tag: "Module", specifier }
  }
  if (!/^\.\.?(?:\/|$)/.test(specifier)) {
    const name = PACKAGE.exec(specifier)?.[1]
    if (name !== undefined && packages.has(name)) return { _tag: "Package", name, specifier }
    return refused(
      `"${specifier}" cannot be imported: a template imports its own files, ${ALLOWED.map((one) => `"${one}"`).join(", ")} and the packages in the "dependencies" of the project's package.json.`,
    )
  }
  const path = specifier.includes("\\") ? null : joined(importer, specifier)
  if (path === null || !`${path}/`.startsWith(SOURCES)) {
    return refused(`"${specifier}" leaves the template's src folder.`)
  }
  for (const ending of ENDINGS) {
    if (paths.has(`${path}${ending}`)) return { _tag: "Own", path: `${path}${ending}` }
  }
  return refused(`"${specifier}" is not a file of this template.`)
}
