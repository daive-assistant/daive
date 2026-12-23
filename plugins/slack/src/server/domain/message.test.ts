import { describe, expect, it } from "@effect/vitest"
import { saidIn } from "./message.ts"

/** An event as it comes: what is undefined is not in it. */
const event = (more: Record<string, unknown> = {}): Record<string, unknown> =>
  JSON.parse(JSON.stringify({ ...PLAIN, ...more }))

const PLAIN = {
  type: "message",
  channel: "C0BACKEND",
  channel_type: "channel",
  user: "U0LEO",
  text: "Rolled back.",
  ts: "1766484000.000100",
  event_ts: "1766484000.000100",
}

describe("what an event of Slack says", () => {
  it("is a message, in the channel or in a thread", () => {
    expect(saidIn(event())).toEqual({
      _tag: "Written",
      channel: "C0BACKEND",
      ts: "1766484000.000100",
      thread: null,
      parent: null,
      from: "U0LEO",
      as: null,
      app: false,
      direct: false,
      text: "Rolled back.",
      files: [],
    })
    expect(
      saidIn(event({ thread_ts: "1766480000.000100", parent_user_id: "U0ADA" })),
    ).toMatchObject({ thread: "1766480000.000100", parent: "U0ADA" })
    // A message that starts a thread names itself.
    expect(saidIn(event({ thread_ts: "1766484000.000100" }))).toMatchObject({ thread: null })
    expect(saidIn(event({ subtype: "thread_broadcast", thread_ts: "1.1" }))).toMatchObject({
      _tag: "Written",
      thread: "1.1",
    })
  })

  it("is an app's, under its name, or a person's through an app", () => {
    expect(
      saidIn(event({ subtype: "bot_message", user: undefined, bot_id: "B0CI", username: "CI" })),
    ).toMatchObject({ from: "B0CI", as: "CI", app: true })
    expect(
      saidIn(event({ bot_id: "B0DAIVE", bot_profile: { name: "Daive" }, user: "U0ADA" })),
    ).toMatchObject({ from: "U0ADA", as: "Daive", app: true })
  })

  it("is a direct message, by its kind of channel or its id", () => {
    expect(saidIn(event({ channel: "D0ANA", channel_type: "im" }))).toMatchObject({ direct: true })
    expect(saidIn(event({ channel: "G0MANY", channel_type: "mpim" }))).toMatchObject({
      direct: true,
    })
    expect(saidIn(event({ channel: "D0ANA", channel_type: undefined }))).toMatchObject({
      direct: true,
    })
    expect(saidIn(event({ channel: "G0OPS", channel_type: "group" }))).toMatchObject({
      direct: false,
    })
  })

  it("names its files, and no more of them", () => {
    const files = [{ id: "F1", name: "graph.png", url_private: "https://x" }, { id: "F2" }]
    expect(saidIn(event({ subtype: "file_share", files }))).toMatchObject({ files: ["graph.png"] })
  })

  it("is a message edited, or deleted", () => {
    const ts = "1766484000.000100"
    expect(
      saidIn({
        type: "message",
        subtype: "message_changed",
        channel: "C0BACKEND",
        ts: "1766484100.000200",
        message: { type: "message", user: "U0LEO", text: "Rolled back at 14:05.", ts },
        previous_message: { type: "message", user: "U0LEO", text: "Rolled back.", ts },
      }),
    ).toEqual({
      _tag: "Edited",
      channel: "C0BACKEND",
      ts,
      text: "Rolled back at 14:05.",
      files: [],
    })
    const deleted = {
      type: "message",
      subtype: "message_deleted",
      channel: "C0BACKEND",
      ts: "1766484100.000200",
      deleted_ts: ts,
    }
    expect(saidIn(deleted)).toEqual({
      _tag: "Deleted",
      channel: "C0BACKEND",
      ts,
      thread: null,
      repliesStay: false,
    })
    expect(saidIn({ ...deleted, previous_message: { ts, thread_ts: "1.1" } })).toMatchObject({
      thread: "1.1",
    })
    // What Slack leaves of one that has replies.
    expect(
      saidIn({
        type: "message",
        subtype: "message_changed",
        channel: "C0BACKEND",
        message: { subtype: "tombstone", ts, thread_ts: ts, text: "This message was deleted." },
      }),
    ).toMatchObject({ _tag: "Deleted", ts, thread: null, repliesStay: true })
  })

  it("is nothing when nobody wrote: someone joined, a reaction, or what does not read", () => {
    for (const nothing of [
      event({ subtype: "channel_join" }),
      event({ subtype: "channel_topic" }),
      { type: "reaction_added", user: "U0LEO" },
      event({ ts: undefined }),
      event({ channel: 3 }),
      { type: "message", subtype: "message_changed", channel: "C0BACKEND" },
      null,
      "message",
    ]) {
      expect(saidIn(nothing)).toBeNull()
    }
  })
})
