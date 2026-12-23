/**
 * A text as it leaves for Slack (pure): its three characters that write something else than
 * themselves are escaped, the only escapes Slack knows. `<@U…>`, `<!here>` and `<https://…|words>`
 * then read as they were typed: no text that leaves can mention anyone, nor hide an address behind
 * words.
 */
export const inertOf = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
