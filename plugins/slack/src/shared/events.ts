import { event, field, notice } from "@daive/sdk/plugin"
import { SlackMessages as M } from "../messages.ts"

/** Who, by their id in Slack, and whether the channel is a private one: never a word. */
const fields = { from: field.optional(field.string()), private: field.boolean() }

/** The notice of what asks me something: off until I turn it on, since Slack rings already. */
const told = (name: "mentioned" | "replied") => ({
  level: "attention" as const,
  label: M.text(`told.${name}`),
  help: M.text(`told.${name}.help`),
  defaultOn: false,
})

/**
 * What happens in Slack, by references only: `slack.channel.message`, about the row `channel`, in
 * the channels I follow alone; and `slack.thread.<name>`, about the row `thread`, for a thread that
 * concerns me, wherever I am but in a direct message.
 */
export const EVENTS = {
  channel: {
    message: event({
      label: M.text("event.message"),
      description:
        "Someone wrote in a channel I follow, me included (`mine`). `channel` is its id in Slack, `thread` the thread the message is in (`<channel>:<ts>` of its first message, its own when it starts one), `from` who wrote it, `bot` whether an app did, `for_me` whether it mentions me or replies in a thread I wrote in.",
      fields: {
        channel: field.idOf("channel"),
        thread: field.idOf("thread"),
        from: field.optional(field.string()),
        mine: field.boolean(),
        bot: field.boolean(),
        for_me: field.boolean(),
      },
    }),
  },
  thread: {
    mentioned: event({
      label: M.text("event.mentioned"),
      description:
        "Someone mentioned me in a channel I am in. `from` is who wrote it. A mention of everyone (@here, @channel, a group) is not one of me.",
      fields,
      notice: told("mentioned"),
    }),
    replied: event({
      label: M.text("event.replied"),
      description: "Someone replied in a thread I wrote in. `from` is who wrote it.",
      fields,
      notice: told("replied"),
    }),
    answered: event({
      label: M.text("event.answered"),
      description:
        "I wrote in a thread that waited for me, from Slack or from Daive. `from` is who waited.",
      fields,
    }),
  },
}

/** What I am told without an event of its own: a run that ended well proposes a reply. */
export const NOTICES = {
  replyProposed: notice({
    level: "attention",
    label: M.text("told.proposed"),
    help: M.text("told.proposed.help"),
  }),
}

/** The name of an event about a thread. */
export type ThreadEvent = keyof typeof EVENTS.thread
