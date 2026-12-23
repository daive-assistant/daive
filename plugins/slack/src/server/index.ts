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
import { makeOpened, makeReadThread } from "./application/opened.ts"
import { registerReads } from "./application/reads.ts"
import { readConnection } from "./application/settings.ts"
import { makeState } from "./application/state.ts"
import { registerThreadKind } from "./application/threadKind.ts"
import { makeThreads } from "./application/threads.ts"
import { makeWatches } from "./application/Watches.ts"

/**
 * The plugin's parts, built once: the client of Slack's Web API, the connection and its "Test
 * connection", the channels I follow, what is heard in memory, the source `live` that writes it, the
 * live connection that tells it, the threads I opened, the kinds and the reads of the catalog, and
 * what the pages read.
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
    const read = makeReadThread(feed, history)
    const opened = yield* makeOpened({ connection, feed, read })
    const threads = makeThreads({ connection, feed, opened, followed, read })
    yield* registerThreadKind({ threads, followed })
    yield* registerReads({ connection, feed, history, threads })
    const state = yield* makeState(connection)
    return SlackRpcs.toLayer(
      Effect.succeed({
        WatchSlack: () => state,
        WatchFeed: () => feed.changes,
        WatchThread: ({ id }) => threads.watch(id),
        OpenThread: ({ link }) => threads.open(link),
      }),
    )
  }),
)

export default defineServerPlugin(SlackPlugin, { layer: Live })
