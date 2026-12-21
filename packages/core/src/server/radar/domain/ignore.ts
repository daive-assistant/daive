/**
 * The paths the radar ignores (`DEFAULT_RADAR_IGNORE`, then a workspace's own list). Pure.
 *
 * A pattern is a glob from the repository's top: `*` is any run of characters but `/`, `**` any
 * run at all (followed by a `/`, it may stand for no folder: `x` at the top matches it too), `?` one character but `/`, `\` makes the next
 * character itself; every other character is itself (`[id].tsx` included). A pattern that starts
 * with `!` gives back what an earlier one ignored. The last pattern that matches a path decides.
 */

const escaped = (char: string) => char.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")

/** The regular expression of one glob (without its `!`). */
export const globRegExp = (glob: string): RegExp => {
  let out = ""
  for (let at = 0; at < glob.length; at++) {
    const char = glob[at] ?? ""
    if (char === "\\") {
      at++
      out += escaped(glob[at] ?? "\\")
    } else if (char === "*") {
      if (glob[at + 1] === "*") {
        const slashAfter = glob[at + 2] === "/"
        const startOfPart = at === 0 || glob[at - 1] === "/"
        if (slashAfter && startOfPart) {
          // `**/`: any folders, none included.
          out += "(?:.*/)?"
          at += 2
        } else {
          out += ".*"
          at += 1
        }
      } else out += "[^/]*"
    } else if (char === "?") out += "[^/]"
    else out += escaped(char)
  }
  return new RegExp(`^${out}$`)
}

/** A list of patterns, read once: whether it ignores a path. */
export const ignoreOf = (patterns: ReadonlyArray<string>): ((path: string) => boolean) => {
  const rules = patterns
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern !== "")
    .map((pattern) =>
      pattern.startsWith("!")
        ? { keep: true, test: globRegExp(pattern.slice(1)) }
        : { keep: false, test: globRegExp(pattern) },
    )
  return (path) => {
    let ignored = false
    for (const rule of rules) if (rule.test.test(path)) ignored = !rule.keep
    return ignored
  }
}

/** `path` as a pattern that matches it alone: its special characters protected. */
export const exactPattern = (path: string): string => path.replace(/[\\*?!]/g, "\\$&")
