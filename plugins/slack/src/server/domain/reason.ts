import type { ForMe } from "../../shared/index.ts"

/** Someone named in a text, as Slack writes it: `<@U0ANA>`, or `<@U0ANA|ana>`. */
const MENTION = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g

/**
 * The people a text names, each once. What names many at once is nobody here: `<!here>`,
 * `<!channel>`, `<!everyone>` and a group (`<!subteam^…>`).
 */
export const mentionsOf = (text: string): ReadonlyArray<string> => [
  ...new Set(Array.from(text.matchAll(MENTION), ([, id]) => id ?? "")),
]

/** A channel named in a text: `<#C0BACKEND>`, or `<#C0BACKEND|backend>`. */
const CHANNEL = /<#([A-Z0-9]+)(?:\|[^>]*)?>/g

/** The channels a text names. */
export const channelsNamedIn = (text: string): ReadonlyArray<string> =>
  Array.from(text.matchAll(CHANNEL), ([, id]) => id ?? "")

/** Why a message is for me, or `null`: what I wrote never is. */
export const reasonOf = (message: {
  readonly mine: boolean
  readonly text: string
  /** It replies in a thread I wrote in. */
  readonly inMyThread: boolean
  readonly me: string
}): ForMe | null => {
  if (message.mine) return null
  if (mentionsOf(message.text).includes(message.me)) return "mentioned"
  return message.inMyThread ? "replied" : null
}
