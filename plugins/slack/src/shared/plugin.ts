import { Refused } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { EVENTS } from "./events.ts"
import { Feed, SlackState, ThreadView } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { SLACK_STORE } from "./store.ts"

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
) {}

/**
 * The Slack plugin, declared once: its RPCs, its settings, its store and its events, which every side
 * and the tests take by reference (`SlackPlugin.settings.userToken`).
 */
export const SlackPlugin = definePlugin("slack", {
  rpcs: SlackRpcs,
  settings: SETTINGS,
  store: SLACK_STORE,
  events: EVENTS,
})
