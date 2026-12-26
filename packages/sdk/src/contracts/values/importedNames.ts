const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The names `code` takes from `specifier`, once each, in the order first met: those its named
 * imports bring (`import { a, b as c }` gives `a` and `b`), and those it reads through a namespace
 * import (`import * as m`, then `m.a`). Type-only imports bring none. A reader of the text, not a
 * compiler: an import written in a comment or a string counts too.
 */
export const importedNames = (code: string, specifier: string): ReadonlyArray<string> => {
  const from = `\\s*from\\s*["']${escapeRegExp(specifier)}["']`
  const names = new Set<string>()
  const named = new RegExp(`^import\\s+(?:[\\w$]+\\s*,\\s*)?\\{([^}]*)\\}${from}`, "gm")
  for (const found of code.matchAll(named)) {
    for (const part of (found[1] ?? "").split(",")) {
      const [name = ""] = part.trim().split(/\s+as\s+/)
      if (name !== "" && !name.startsWith("type ")) names.add(name)
    }
  }
  const namespace = new RegExp(
    `^import\\s+(?:[\\w$]+\\s*,\\s*)?\\*\\s*as\\s+([\\w$]+)${from}`,
    "gm",
  )
  for (const found of code.matchAll(namespace)) {
    const read = new RegExp(
      `(?<![\\w$.])${escapeRegExp(found[1] ?? "")}\\s*\\??\\.\\s*([\\w$]+)`,
      "g",
    )
    for (const use of code.matchAll(read)) names.add(use[1] ?? "")
  }
  return [...names]
}
