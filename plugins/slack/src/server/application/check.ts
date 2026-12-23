import { type ConnectionProbe, PluginSettings, type RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { missingScopesOf, SlackPlugin } from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"

/**
 * "Test connection", Slack's part (`auth.test`): in which workspace, who I am there, and what the
 * app may do. The core says a missing token, a refused one, an unreachable Slack and a request the
 * vault did not send.
 */
export const probe =
  (web: SlackWeb) =>
  (connection: SlackConnection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const { space, me, scopes } = yield* web.identity(connection)
      const { allowWrites } = yield* (yield* PluginSettings).read(SlackPlugin.settings)
      const missing = missingScopesOf(scopes, { post: allowWrites })
      return {
        user: me.name,
        readOnly: !allowWrites,
        summary:
          missing.length === 0
            ? M.text("connect.connected", { workspace: space.name, user: me.name })
            : M.text("scope.missing", { scope: missing.join(", ") }),
        facts: [
          { label: M.text("check.workspace"), value: space.name, tone: "ok" },
          { label: M.text("check.user"), value: me.name, tone: "ok" },
          ...(scopes.length === 0
            ? []
            : [
                {
                  label: M.text("check.scopes"),
                  value: scopes.join(", "),
                  tone: "neutral" as const,
                },
              ]),
          ...(missing.length === 0
            ? []
            : [
                {
                  label: M.text("check.missing"),
                  value: missing.join(", "),
                  tone: "danger" as const,
                },
              ]),
        ],
      }
    })
