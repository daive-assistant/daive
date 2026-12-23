/** What Slack writes between `<` and `>`: someone, a channel, everyone, or an address. */
const TOKEN = /<([^<>]+)>/g

/** The names the text's people are shown by. */
type Names = ReadonlyMap<string, string>

const tokenOf = (token: string, names: Names): string => {
  const bar = token.indexOf("|")
  const [what, label] = bar === -1 ? [token, ""] : [token.slice(0, bar), token.slice(bar + 1)]
  if (what.startsWith("@")) return `@${names.get(what.slice(1)) ?? (label || what.slice(1))}`
  if (what.startsWith("#")) return `#${label || what.slice(1)}`
  // Everyone at once (`!here`), a group (`!subteam^…`), a date: by its label, else its name.
  if (what.startsWith("!")) return label || `@${what.slice(1)}`
  return label === "" || label === what ? what : `${label} (${what})`
}

/**
 * A message as it reads (pure): the people by their names, the addresses in full beside the words
 * that hide them, Slack's escapes undone. Its bold and its lists stay as they were typed.
 */
export const plainOf = (text: string, names: Names): string =>
  text
    .replace(TOKEN, (_, token: string) => tokenOf(token, names))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
