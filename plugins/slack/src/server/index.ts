import { defineServerPlugin, makeConnection, Store } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SlackPlugin, SlackRpcs, SOCKET } from "../shared/index.ts"
import { makeSocket } from "./adapters/socket.ts"
import { makeWeb } from "./adapters/web.ts"
import { probe } from "./application/check.ts"
import { makeFeed } from "./application/feed.ts"
import { makeLive } from "./application/live.ts"
import { readConnection } from "./application/settings.ts"
import { makeState } from "./application/state.ts"

/**
 * The plugin's parts, built once: the client of Slack's Web API, the connection and its "Test
 * connection", what is heard in memory, the source `live` that writes it, the live connection that
 * tells it, and what the page reads.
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
    const feed = yield* makeFeed({ web, connection })
    const live = yield* makeLive({ web, connection, feed })
    const socket = yield* makeSocket({
      web,
      connection,
      listener: {
        opened: Effect.andThen(live.opened, feed.opened),
        alive: feed.alive,
        heard: feed.heard,
      },
    })
    yield* store.channel(SOCKET, socket)
    const state = yield* makeState(connection)
    return SlackRpcs.toLayer(
      Effect.succeed({ WatchSlack: () => state, WatchFeed: () => feed.changes }),
    )
  }),
)

export default defineServerPlugin(SlackPlugin, { layer: Live })
