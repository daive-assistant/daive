import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { LinearPlugin, LinearRpcs } from "../shared/index.ts"
import { makeGraphQL } from "./adapters/graphql.ts"
import { probe } from "./application/check.ts"
import { makeIssues } from "./application/issues.ts"
import { registerKind } from "./application/kind.ts"
import { readConnection } from "./application/settings.ts"
import { makePace, makeSync } from "./application/sync.ts"
import { issueViewOf, makeFollowing, makeViews } from "./application/views.ts"

/**
 * The plugin's parts, built once: the client of Linear's GraphQL API and the pace its limits set,
 * the connection and its "Test connection", my views and the Linear views they follow, the copy in
 * the store, the page of an issue, the issue kind of the catalog, and the RPCs the page reads.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const pace = yield* makePace
    const graphql = yield* makeGraphQL(pace.heard)
    const connection = yield* makeConnection({
      service: "Linear",
      read: readConnection,
      where: (linear) => new URL(linear.url).host,
      probe: probe(graphql),
    })
    const views = yield* makeViews
    const following = yield* makeFollowing({ graphql, connection, pace, views })
    const sync = yield* makeSync({ graphql, connection, pace, views, following })
    const issues = yield* makeIssues({ graphql, connection, pace, sync })
    yield* registerKind({ sync, views, following })
    return LinearRpcs.toLayer(
      Effect.succeed({
        WatchLinear: () => sync.state,
        WatchIssues: (query) => sync.issues(query),
        SaveIssueView: (input) => Effect.map(views.save(input), issueViewOf),
        RemoveIssueView: ({ id }) => views.remove(id),
        WatchIssue: ({ key }) => issues.watch(key),
        ListTeamValues: ({ team }) => issues.teamValues(team),
      }),
    )
  }),
)

export default defineServerPlugin(LinearPlugin, { layer: Live })
