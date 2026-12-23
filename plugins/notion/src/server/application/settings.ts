import type { Text } from "@daive/sdk/contracts"
import type { SettingsOf } from "@daive/sdk/plugin"
import { type ConnectionProbe, PluginSettings, RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import { NotionPlugin } from "../../shared/index.ts"
import { CONNECTION_TOKEN, type NotionApi, type NotionConnection } from "../adapters/rest.ts"

/** The settings as the plugin reads them (`shared/settings.ts`). */
export type NotionSettings = SettingsOf<typeof NotionPlugin>

/** The settings now: never a failure, a value that does not decode reads as its default. */
export const readSettings: Effect.Effect<NotionSettings, never, PluginSettings> = Effect.gen(
  function* () {
    return yield* (yield* PluginSettings).read(NotionPlugin.settings)
  },
)

/** Where Notion answers and with what token, or `null` while the token is missing. */
export const readConnection: Effect.Effect<NotionConnection | null, never, PluginSettings> =
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const { url } = yield* settings.read(NotionPlugin.settings)
    const token = yield* settings.secret(NotionPlugin.settings.token)
    return token === null ? null : { url, token }
  })

/** What a connection's token fails with, wherever it is met: it is refused, and says why by its code. */
export const connectionTokenError = (): RemoteError =>
  new RemoteError({ reason: "refused", status: null, code: CONNECTION_TOKEN })

/** The failure Notion's part says itself: a connection's token, which is valid but not mine. */
export const sayFailure = (error: RemoteError): Text | null =>
  error.code === CONNECTION_TOKEN ? M.text("state.connectionToken") : null

/**
 * "Test connection", Notion's part: who the token is and in which workspace, and whether Claude may
 * propose writes. Never the token nor an email. A connection's token is refused: Daive acts as me.
 */
export const probe =
  (api: NotionApi) =>
  (connection: NotionConnection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const owner = yield* api.me(connection)
      if (owner._tag === "Connection") return yield* connectionTokenError()
      const { allowWrites } = yield* readSettings
      const { user, workspace } = owner.account
      return {
        user: user.name,
        readOnly: !allowWrites,
        summary: M.text(allowWrites ? "check.writes" : "check.reads", {
          user: user.name,
          workspace: workspace.name,
        }),
        facts: [
          { label: M.text("check.workspace"), value: workspace.name, tone: "neutral" },
          { label: M.text("check.user"), value: user.name, tone: "ok" },
        ],
      }
    })
