import { definePlugin } from "@daive/sdk/plugin"
import { Rpc, RpcGroup } from "effect/rpc"
import { EVENTS } from "./events.ts"
import { Feed, SlackState } from "./model.ts"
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
