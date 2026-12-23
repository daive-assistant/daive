import type { ConnectionProbe, GraphQLClient, PluginSettings, RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import type { LinearConnection } from "../adapters/graphql.ts"
import { ViewerAnswer, viewerQuery } from "../domain/queries.ts"
import { readSettings } from "./settings.ts"

/**
 * "Test connection", Linear's part (`Viewer`): who the key is and in which workspace, and whether
 * Daive may write. A key's rights cannot be read: a team it may not write in is learned at the
 * first refusal. Never the key itself. The core says a missing key, a refused key and an
 * unreachable Linear.
 */
export const probe =
  (graphql: GraphQLClient<LinearConnection>) =>
  (connection: LinearConnection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const { viewer, organization } = yield* graphql.query(connection, viewerQuery, ViewerAnswer)
      const { allowWrites } = yield* readSettings
      const user = viewer.displayName === "" ? viewer.name : viewer.displayName
      return {
        user,
        readOnly: !allowWrites,
        summary: M.text(allowWrites ? "check.writes" : "check.reads", {
          user,
          workspace: organization.name,
        }),
        facts: [
          { label: M.text("check.workspace"), value: organization.name, tone: "neutral" },
          { label: M.text("check.user"), value: user, tone: "ok" },
        ],
      }
    })
