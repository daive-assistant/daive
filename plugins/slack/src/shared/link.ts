import type { Space } from "./model.ts"

/** The link of a message in Slack ("Copy link"), as the thread it shows (pure). */

/** What a pasted text is. */
export type ThreadLink =
  | { readonly _tag: "Thread"; readonly channel: string; readonly ts: string }
  /** A message of a direct one: no page shows it, and Claude never reads one. */
  | { readonly _tag: "Direct" }
  | { readonly _tag: "OtherSpace" }
  | { readonly _tag: "NotALink" }

/** `/archives/<channel>/p<ts without its point>`. */
const PATH = /^\/archives\/([A-Z][A-Z0-9]+)\/p(\d+)(\d{6})\/?$/
const TS = /^\d+\.\d{6}$/

const NOT_A_LINK: ThreadLink = { _tag: "NotALink" }

/**
 * The thread `text` links to in `space`: the one a reply is in (`thread_ts`), else the one the
 * message starts. The whole text is the link, or it is none: what only holds one opens nothing.
 */
export const threadOfLink = (text: string, space: Pick<Space, "url">): ThreadLink => {
  const typed = text.trim()
  if (/\s/.test(typed) || !URL.canParse(typed) || !URL.canParse(space.url)) return NOT_A_LINK
  const { protocol, host, pathname, searchParams } = new URL(typed)
  const [, channel, seconds, micros] = PATH.exec(pathname) ?? []
  if (!/^https?:$/.test(protocol) || channel === undefined) return NOT_A_LINK
  if (host !== new URL(space.url).host) {
    return host.endsWith(".slack.com") ? { _tag: "OtherSpace" } : NOT_A_LINK
  }
  if (channel.startsWith("D")) return { _tag: "Direct" }
  const ts = searchParams.get("thread_ts") ?? `${seconds}.${micros}`
  return /^[CG]/.test(channel) && TS.test(ts) ? { _tag: "Thread", channel, ts } : NOT_A_LINK
}
