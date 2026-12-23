import { PluginSettings } from "@daive/sdk/server"
import { Effect } from "effect"
import { SlackPlugin } from "../../shared/index.ts"
import type { SlackConnection } from "../adapters/web.ts"

/**
 * Where Slack answers and with what token, or `null` while the user token is missing. The token is
 * a name: the vault alone has its value.
 */
export const readConnection: Effect.Effect<SlackConnection | null, never, PluginSettings> =
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const { url } = yield* settings.read(SlackPlugin.settings)
    const token = yield* settings.secret(SlackPlugin.settings.userToken)
    return token === null ? null : { url: url.replace(/\/+$/, ""), token }
  })
