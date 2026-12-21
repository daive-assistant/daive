import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { LinearPlugin, LinearRpcs } from "../shared/index.ts"
import { makeGraphQL } from "./adapters/graphql.ts"
import { probe } from "./application/check.ts"
import { registerKind } from "./application/kind.ts"
import { readConnection } from "./application/settings.ts"
import { makePace, makeSync } from "./application/sync.ts"

/**
 * The plugin's parts, built once: the client of Linear's GraphQL API and the pace its limits set,
 * the connection and its "Test connection", the copy in the store, the issue kind of the catalog,
 * and the RPCs the page reads.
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
    const sync = yield* makeSync({ graphql, connection, pace })
    yield* registerKind({ sync })
    return LinearRpcs.toLayer(
      Effect.succeed({
        WatchLinear: () => sync.state,
        WatchIssues: ({ view }) => sync.issues(view),
      }),
    )
  }),
)

export default defineServerPlugin(LinearPlugin, { layer: Live })
