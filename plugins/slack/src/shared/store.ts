import { defineStore } from "@daive/sdk/plugin"
import { SlackMessages as M } from "../messages.ts"

/**
 * What the plugin keeps of Slack, in the core's store: references, never a word of a message.
 *
 * - `channel`: a channel I am in, by its id, and until when one I follow was read (`ChannelRow`).
 * - `thread`: `<channel>:<ts>` of its first message; who asks me something there (`from`), when
 *   (`askedTs`), when I answered (`answeredTs`), its last message (`lastTs`), whether I wrote in it,
 *   and whether its channel is shared with another organization (`outside`). It leaves after 14 days
 *   without a message (`ThreadRow`).
 * - `person`: a member the rows name, by their id (`PersonRow`).
 * - `cursor`: one row, `CURSOR_ID`: the space, me, and until when Slack was heard (`CursorRow`).
 *
 * The source `live`, one instance (`LIVE_KEY`): what I am in and what happens there. The source
 * `opened`, one instance per thread I opened by its link, reads its messages, which stay in memory:
 * the row of one that concerns me is written by `live`, as any other. The channel `socket` says what
 * happens as it happens, for `live`.
 */
export const SLACK_STORE = defineStore({
  version: 1,
  kinds: {
    channel: {
      id: "string",
      fields: {
        name: "string",
        private: "boolean",
        shared: "boolean",
        followed: "boolean",
        lastTs: "string",
      },
    },
    thread: {
      id: "string",
      fields: {
        channel: "string",
        from: "string",
        askedTs: "string",
        answeredTs: "string",
        lastTs: "string",
        wroteIn: "boolean",
        outside: "boolean",
      },
      indexes: ["channel"],
    },
    person: { id: "string", fields: { name: "string" } },
    cursor: { id: "string", fields: {} },
  },
  sources: {
    live: { label: M.text("source.live"), kinds: ["channel", "thread", "person", "cursor"] },
    opened: { label: M.text("source.opened"), kinds: ["thread", "person"] },
  },
  channels: { socket: { label: M.text("channel.socket"), sources: ["live"] } },
})

/** The kind of the channels, of the store and of the catalog (`slack.channel`). */
export const CHANNEL = "channel"
export const CHANNEL_KIND = "slack.channel"

/** The kind of the threads, of the store and of the catalog (`slack.thread`). */
export const THREAD = "thread"
export const THREAD_KIND = "slack.thread"

/** The one instance of the source `live`. */
export const LIVE_KEY = "all"

/** The id of the cursor's one row. */
export const CURSOR_ID = "cursor"

/** The parameters of `live`: another address starts it over, telling nobody. */
export interface LiveParams {
  readonly url: string
}

/** The channel on which Slack says what happens (Socket Mode). */
export const SOCKET = "socket"
