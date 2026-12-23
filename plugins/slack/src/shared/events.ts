import { event, field } from "@daive/sdk/plugin"
import { SlackMessages as M } from "../messages.ts"

/** Who, by their id in Slack, and whether the channel is a private one: never a word. */
const fields = { from: field.optional(field.string()), private: field.boolean() }

/**
 * What happens to a thread that concerns me, wherever I am but in a direct message
 * (`slack.thread.<name>`, about the row `thread`). References only.
 */
export const EVENTS = {
  thread: {
    mentioned: event({
      label: M.text("event.mentioned"),
      description:
        "Someone mentioned me in a channel I am in. `from` is who wrote it. A mention of everyone (@here, @channel, a group) is not one of me.",
      fields,
    }),
    replied: event({
      label: M.text("event.replied"),
      description: "Someone replied in a thread I wrote in. `from` is who wrote it.",
      fields,
    }),
    answered: event({
      label: M.text("event.answered"),
      description:
        "I wrote in a thread that waited for me, from Slack or from Daive. `from` is who waited.",
      fields,
    }),
  },
}

/** The name of an event about a thread. */
export type ThreadEvent = keyof typeof EVENTS.thread
