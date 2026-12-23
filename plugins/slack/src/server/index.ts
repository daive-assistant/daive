import { defineServerPlugin, Journal, makeConnection, Store } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SlackPlugin, SlackRpcs, SOCKET } from "../shared/index.ts"
import { makeSocket } from "./adapters/socket.ts"
import { makeWeb } from "./adapters/web.ts"
import { makeBriefs } from "./application/Briefs.ts"
import { probe } from "./application/check.ts"
import { makeFeed } from "./application/feed.ts"
import { makeFollowing } from "./application/following.ts"
import { makeHistory } from "./application/history.ts"
import { makeFollowed, registerKind } from "./application/kind.ts"
import { makeLive } from "./application/live.ts"
import { makeNotices } from "./application/notices.ts"
import { makeOpened, makeReadThread } from "./application/opened.ts"
import { registerReads } from "./application/reads.ts"
import { makeReplies } from "./application/replies.ts"
import { readConnection } from "./application/settings.ts"
import { makeState } from "./application/state.ts"
import { registerThreadKind } from "./application/threadKind.ts"
import { makeThreads } from "./application/threads.ts"
import { makeTold } from "./application/told.ts"
import { makeWatches } from "./application/Watches.ts"
import { makeWatchRules } from "./application/WatchRules.ts"
import { makeWriter } from "./application/writer.ts"
import { registerWrites } from "./application/writes.ts"

/**
 * The plugin's parts, built once: the client of Slack's Web API, the connection and its "Test
 * connection", the channels I follow, what is heard in memory, the source `live` that writes it, the
 * live connection that tells it, the threads I opened, the kinds and the reads of the catalog, the one
 * write, the automation and the brief of each channel I follow, and what the pages read and ask.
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
    const notices = yield* makeNotices(feed)
    const told = makeTold(yield* Journal)
    const live = yield* makeLive({ web, connection, feed, history, watches, told, notices })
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
    yield* registerReads({ connection, feed, history, threads, told })
    const writer = yield* makeWriter({ web, connection, feed, read, live })
    yield* registerWrites({ writer, feed, threads })
    const watchRules = yield* makeWatchRules({ watches, feed })
    const briefs = yield* makeBriefs({ watches, feed, told, notices })
    const following = yield* makeFollowing({ watches, watchRules, feed })
    const replies = makeReplies({ watches, writer })
    const state = yield* makeState(connection)
    return SlackRpcs.toLayer(
      Effect.succeed({
        WatchSlack: () => state,
        WatchFeed: () => feed.changes,
        WatchThread: ({ id }) => threads.watch(id),
        OpenThread: ({ link }) => threads.open(link),
        WatchJoinedChannels: () => feed.joined,
        WatchWatches: () => briefs.changes,
        SaveWatch: following.save,
        PauseWatch: ({ channel, paused }) => following.pause(channel, paused),
        RemoveWatch: ({ channel }) => following.remove(channel),
        DismissReply: ({ channel, reply }) => following.dismiss(channel, reply),
        SendReply: replies.send,
      }),
    )
  }),
)

export default defineServerPlugin(SlackPlugin, { layer: Live })
