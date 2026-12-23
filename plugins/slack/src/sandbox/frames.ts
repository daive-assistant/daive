import type { FakeMessage, FakeSlack } from "./world.ts"

/** What the fake Slack says on a live connection, as Socket Mode says it (pure). */

/** The first thing said, once the connection works. */
export const helloOf = (connections: number) => ({
  type: "hello",
  num_connections: connections,
  debug_info: { host: "applink-0", approximate_connection_time: 18060 },
  connection_info: { app_id: "A0DAIVE" },
})

/** Slack asks to come back on another connection. */
export const DISCONNECT = { type: "disconnect", reason: "refresh_requested" }

const envelope = (world: FakeSlack, id: string, event: Readonly<Record<string, unknown>>) => ({
  type: "events_api",
  envelope_id: `env-${id}`,
  accepts_response_payload: false,
  retry_attempt: 0,
  retry_reason: "",
  payload: {
    type: "event_callback",
    team_id: world.space.id,
    api_app_id: "A0DAIVE",
    event_id: `Ev${id}`,
    event: { type: "message", event_ts: id, ...event },
  },
})

const typeOf = (world: FakeSlack, channel: string) =>
  world.channels.find((one) => one.id === channel)?.private === true ? "group" : "channel"

/** Its author, its words, and the thread it replies in. */
const bodyOf = (world: FakeSlack, { channel, ts, user, text, thread }: FakeMessage) => {
  const parent = world.messages.find((one) => one.channel === channel && one.ts === thread)
  return {
    user,
    text,
    ts,
    ...(thread === null ? {} : { thread_ts: thread }),
    ...(parent === undefined ? {} : { parent_user_id: parent.user }),
  }
}

/** Someone wrote `message`. */
export const writtenFrame = (world: FakeSlack, message: FakeMessage) =>
  envelope(world, `${message.channel}-${message.ts}`, {
    ...bodyOf(world, message),
    channel: message.channel,
    channel_type: typeOf(world, message.channel),
  })

/** `message` was deleted. */
export const deletedFrame = (world: FakeSlack, message: FakeMessage) =>
  envelope(world, `${message.channel}-${message.ts}-deleted`, {
    subtype: "message_deleted",
    hidden: true,
    channel: message.channel,
    channel_type: typeOf(world, message.channel),
    deleted_ts: message.ts,
    previous_message: { type: "message", ...bodyOf(world, message) },
  })
