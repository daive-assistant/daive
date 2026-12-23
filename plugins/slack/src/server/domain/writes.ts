import { inertOf } from "./inert.ts"

/**
 * Every write Daive may send to Slack, as the closed list of its methods: one, a reply in a thread,
 * and the fields of it, nothing else (pure). No message outside of a thread, no edit, no reaction,
 * nothing under another name than mine.
 */

/** The method that posts a message. */
export const POST_MESSAGE = "chat.postMessage"

/** The characters of a reply as it leaves, at most: past them, Slack may cut it in several. */
export const REPLY_MAX = 4_000

/** A write as it leaves. */
export interface SlackWrite {
  readonly method: typeof POST_MESSAGE
  readonly params: {
    readonly channel: string
    readonly thread_ts: string
    readonly text: string
    /** Slack makes no mention nor link of what is written plainly. */
    readonly parse: "none"
    readonly unfurl_links: false
    readonly unfurl_media: false
  }
}

/** The request that posts `text`, made inert here whoever wrote it, in the thread `thread`. */
export const requestOf = (reply: {
  readonly channel: string
  /** The `ts` of the message the thread starts from. */
  readonly thread: string
  readonly text: string
}): SlackWrite => ({
  method: POST_MESSAGE,
  params: {
    channel: reply.channel,
    thread_ts: reply.thread,
    text: inertOf(reply.text),
    parse: "none",
    unfurl_links: false,
    unfurl_media: false,
  },
})
