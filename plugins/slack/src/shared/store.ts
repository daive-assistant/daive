import { defineStore } from "@daive/sdk/plugin"
import { SlackMessages as M } from "../messages.ts"

/**
 * What the plugin keeps of Slack, in the core's store: references, never a word of a message.
 *
 * - `channel`: a channel I am in, by its id (`ChannelRow`).
 * - `thread`: `<channel>:<ts>` of its first message; who asks me something there (`from`), when
 *   (`askedTs`), when I answered (`answeredTs`), its last message (`lastTs`), whether I wrote in it,
 *   and whether its channel is shared with another organization (`outside`).
 * - `person`: a member the rows name, by their id.
 * - `cursor`: one row, `CURSOR_ID`: the space, me, and until when Slack was heard (`CursorRow`).
 *
 * The source `live`, one instance (`LIVE_KEY`): what I am in and what happens there. The source
 * `opened`, one instance per thread I opened by its link.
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
})

/** The one instance of the source `live`. */
export const LIVE_KEY = "all"

/** The id of the cursor's one row. */
export const CURSOR_ID = "cursor"

/** The parameters of `live`: another address starts it over, telling nobody. */
export interface LiveParams {
  readonly url: string
}
