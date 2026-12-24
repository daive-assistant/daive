import { PluginRpcs, PluginsMessages, Refused } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { DevChannel } from "../../platform/index.ts"
import { Plugins } from "../application/PluginHost.ts"

/** Why the `daive` command starts the server again when I ask from the page. */
const RESTART_ASKED = "a restart was asked from Daive's page"

/** `PluginRpcs`: each handler hands over to `Plugins`, or to the channel of the command. */
export const PluginHandlers = PluginRpcs.toLayer(
  Effect.gen(function* () {
    const plugins = yield* Plugins
    const channel = yield* DevChannel
    return PluginRpcs.of({
      WatchPlugins: () => plugins.changes,
      ReloadPlugin: ({ id }) => plugins.reloadOne(id),
      SetPluginEnabled: ({ id, enabled }) => plugins.setEnabled(id, enabled),
      RestartDaive: () =>
        channel.watched
          ? channel.tell({ v: 1, type: "restart", why: RESTART_ASKED })
          : Effect.fail(new Refused({ message: PluginsMessages.text("restartNotWatched") })),
    })
  }),
)
