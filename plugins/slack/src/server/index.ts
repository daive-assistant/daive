import { defineServerPlugin, makeConnection, Store } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SlackPlugin, SlackRpcs, SOCKET } from "../shared/index.ts"
import { makeSocket } from "./adapters/socket.ts"
import { makeWeb } from "./adapters/web.ts"
import { probe } from "./application/check.ts"
import { makeFeed } from "./application/feed.ts"
import { makeHistory } from "./application/history.ts"
import { makeFollowed, registerKind } from "./application/kind.ts"
import { makeLive } from "./application/live.ts"
import { registerReads } from "./application/reads.ts"
import { readConnection } from "./application/settings.ts"
import { makeState } from "./application/state.ts"
import { makeWatches } from "./application/Watches.ts"

/**
 * The plugin's parts, built once: the client of Slack's Web API, the connection and its "Test
 * connection", the channels I follow, what is heard in memory, the source `live` that writes it, the
 * live connection that tells it, the kind and the reads of the catalog, and what the page reads.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const store = yield* Store
    const web = yield* makeWeb
    const connection = yield* makeConnection({
      service: "Slack",
      read: readConnection,
      where: (slack) => new URL(slack.url).host,
      probe: probe(web),
    })
    const watches = yield* makeWatches
    const feed = yield* makeFeed({
      web,
      connection,
      followed: () => new Set(watches.now().watches.keys()),
    })
    const history = makeHistory(web)
    const live = yield* makeLive({ web, connection, feed, history, watches })
    const socket = yield* makeSocket({
      web,
      connection,
      listener: {
        opened: (alone) => Effect.andThen(live.opened(alone), feed.opened),
        closed: live.closed,
        alive: feed.alive,
        heard: feed.heard,
      },
    })
    yield* store.channel(SOCKET, socket)
    const followed = yield* makeFollowed(watches)
    yield* registerKind({ followed, source: live.source })
    yield* registerReads({ connection, feed, history, followed })
    const state = yield* makeState(connection)
    return SlackRpcs.toLayer(
      Effect.succeed({ WatchSlack: () => state, WatchFeed: () => feed.changes }),
    )
  }),
)

export default defineServerPlugin(SlackPlugin, { layer: Live })
