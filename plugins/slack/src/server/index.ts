import { defineServerPlugin, makeConnection } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SlackPlugin, SlackRpcs } from "../shared/index.ts"
import { makeWeb } from "./adapters/web.ts"
import { probe } from "./application/check.ts"
import { makeLive } from "./application/live.ts"
import { readConnection } from "./application/settings.ts"
import { makeState } from "./application/state.ts"

/**
 * The plugin's parts, built once: the client of Slack's Web API, the connection and its "Test
 * connection", the source `live`, and what the page reads.
 */
const Live = Layer.unwrap(
  Effect.gen(function* () {
    const web = yield* makeWeb
    const connection = yield* makeConnection({
      service: "Slack",
      read: readConnection,
      where: (slack) => new URL(slack.url).host,
      probe: probe(web),
    })
    yield* makeLive({ web, connection })
    const state = yield* makeState(connection)
    return SlackRpcs.toLayer(Effect.succeed({ WatchSlack: () => state }))
  }),
)

export default defineServerPlugin(SlackPlugin, { layer: Live })
