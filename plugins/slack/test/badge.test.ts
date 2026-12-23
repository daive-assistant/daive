import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { channelId, dataSourceId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { LIVE_KEY, SlackPlugin, SOCKET } from "../src/shared/index.ts"
import { badgeOf, linesOf } from "../src/web/model/feed.ts"

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const SOCKET_ID = channelId("slack", SOCKET)

describe("the badge of Slack in the menu", () => {
  it.live(
    "goes up when someone mentions me, and down when I answer from elsewhere",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const core = yield* coreClient
        const slack = yield* pluginClient(SlackPlugin)
        const sources = yield* until(core.WatchDataSources(), (all) =>
          all.some((one) => one.id === LIVE && one.live && one.state === "ok"),
        )
        const channels = yield* until(core.WatchChannels(), (all) =>
          all.some((one) => one.id === SOCKET_ID && one.state === "open"),
        )
        const status = sources.find((one) => one.id === LIVE)
        const channel = channels.find((one) => one.id === SOCKET_ID) ?? null

        yield* sandbox.Happen({ cue: "slack/mentioned" })
        const asked = yield* until(slack.WatchFeed(), (feed) => feed.messages.length === 1)
        assert.deepStrictEqual(badgeOf(asked, status, channel), { count: 1, tone: "waiting" })
        assert.lengthOf(linesOf(asked, "forMe"), 1)

        yield* sandbox.Happen({ cue: "slack/i-answer-elsewhere" })
        const answered = yield* until(slack.WatchFeed(), (feed) => feed.messages.length === 2)
        assert.isNull(badgeOf(answered, status, channel))
        assert.lengthOf(linesOf(answered, "forMe"), 0)
        assert.lengthOf(linesOf(answered, "mine"), 1)
      }).pipe(Effect.scoped, Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" }))),
    60_000,
  )
})
