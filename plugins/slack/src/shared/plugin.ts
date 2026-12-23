import { Refused } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { EVENTS, NOTICES } from "./events.ts"
import { Feed, JoinedChannel, SlackState, ThreadView } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { SLACK_STORE } from "./store.ts"
import { WatchesView, WatchSettings } from "./watch.ts"

/** The RPCs of the Slack plugin, served on its own socket. */
export class SlackRpcs extends RpcGroup.make(
  /** Whether Slack is connected, as whom, and what the app may do: at once, then on every change. */
  Rpc.make("WatchSlack", { success: SlackState, stream: true }),
  /**
   * What happens in my channels: what is in memory at once, then on every message, before anything
   * of it is written.
   */
  Rpc.make("WatchFeed", { success: Feed, stream: true }),
  /** A thread: read again while it is watched when Claude may read it, and opened by nobody here. */
  Rpc.make("WatchThread", {
    payload: { id: Schema.String },
    success: ThreadView,
    stream: true,
  }),
  /**
   * My gesture: opens the thread of a link I pasted, which Claude may read from then on. The only
   * way to one that does not wait for me and is in no channel I follow. Its id.
   */
  Rpc.make("OpenThread", {
    payload: { link: Schema.String },
    success: Schema.String,
    error: Refused,
  }),
  /**
   * The channels I am in, by name, to follow one: at once, then on every change. `null` before
   * Slack said it, and while it is not connected.
   */
  Rpc.make("WatchJoinedChannels", {
    success: Schema.NullOr(Schema.Array(JoinedChannel)),
    stream: true,
  }),
  /** The channels I follow, by name, with where each stands: at once, then on every change. */
  Rpc.make("WatchWatches", { success: WatchesView, stream: true }),
  /**
   * Follows a channel, or changes how I follow it: its brief and its replies stay. Its automation
   * is there once this answers, and asks me before each start until I let it start alone.
   */
  Rpc.make("SaveWatch", { payload: WatchSettings, error: Refused }),
  /** What is written in the channel launches nothing, until I go on. */
  Rpc.make("PauseWatch", {
    payload: { channel: Schema.String, paused: Schema.Boolean },
    error: Refused,
  }),
  /** Stops following the channel: its file, its automation and the runs that wait are gone. */
  Rpc.make("RemoveWatch", { payload: { channel: Schema.String }, error: Refused }),
  /** I will not send this reply: it is no longer proposed. */
  Rpc.make("DismissReply", {
    payload: { channel: Schema.String, reply: Schema.String },
    error: Refused,
  }),
  /**
   * My gesture: posts `body` in a thread, as me, once, as it reads. `proposal`: the reply Claude
   * proposed there, as it was or corrected; one I sent or dismissed meanwhile does not leave.
   */
  Rpc.make("SendReply", {
    payload: {
      thread: Schema.String,
      body: Schema.String,
      proposal: Schema.optionalKey(Schema.String),
    },
    error: Refused,
  }),
) {}

/**
 * The Slack plugin, declared once: its RPCs, its settings, its store, its events and its notices,
 * which every side and the tests take by reference (`SlackPlugin.settings.userToken`).
 */
export const SlackPlugin = definePlugin("slack", {
  rpcs: SlackRpcs,
  settings: SETTINGS,
  store: SLACK_STORE,
  events: EVENTS,
  notices: NOTICES,
})
