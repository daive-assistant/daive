import { definePlugin } from "@daive/sdk/plugin"
import { Rpc, RpcGroup } from "effect/rpc"
import { SlackState } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { SLACK_STORE } from "./store.ts"

/** The RPCs of the Slack plugin, served on its own socket. */
export class SlackRpcs extends RpcGroup.make(
  /** Whether Slack is connected, as whom, and what the app may do: at once, then on every change. */
  Rpc.make("WatchSlack", { success: SlackState, stream: true }),
) {}

/**
 * The Slack plugin, declared once: its RPCs, its settings and its store, which every side and the
 * tests take by reference (`SlackPlugin.settings.userToken`).
 */
export const SlackPlugin = definePlugin("slack", {
  rpcs: SlackRpcs,
  settings: SETTINGS,
  store: SLACK_STORE,
})
