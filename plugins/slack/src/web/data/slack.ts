import { DaiveClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { SlackPlugin } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const SlackClient = pluginClient(SlackPlugin)

/** Whether Slack is connected, as whom, and what the app may do: alive across pages. */
export const slackAtom = watchAtom(SlackClient, "WatchSlack", undefined).pipe(Atom.keepAlive)

/** "Test connection", on the saved settings. */
export const checkAtom = DaiveClient.mutation("CheckPluginSettings")
