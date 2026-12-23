import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { channelId, dataSourceId, seenOf } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { EXPORT_THREAD } from "../src/sandbox/world.ts"
import { LIVE_KEY, SlackPlugin, SOCKET } from "../src/shared/index.ts"
import { filesOf, temporaryHome, told, turnOn } from "./home.ts"

/** The whole journey, on the sandbox of the example: its seed `follow`, its fake Slack, its cues. */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const SOCKET_ID = channelId("slack", SOCKET)
const INCIDENTS = EXPORT_THREAD.channel
const THREAD = `${INCIDENTS}:${EXPORT_THREAD.ts}`

describe("the sandbox of the Slack plugin", () => {
  it.live(
    "goes from the connection to a reply sent, and to a channel I no longer follow",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const slack = yield* pluginClient(SlackPlugin)
          const happen = (cue: string, args: Record<string, unknown> = {}) =>
            sandbox.Happen({ cue, args })
          const taken = sandbox.ListFakeWrites({ plugin: "slack" })
          /** The automation of the channel, once it is as `is` says. */
          const ruleOnce = (is: (one: { readonly held?: number | undefined }) => boolean) =>
            Effect.map(
              until(core.WatchAutomations(), ({ rules }) =>
                rules.some((one) => one.owner === "slack" && one.sight !== null && is(one)),
              ),
              ({ rules }) => rules.find((one) => one.owner === "slack"),
            )

          // Connected: the workspace, and me.
          const check = yield* core.CheckPluginSettings({ plugin: "slack" })
          assert.deepStrictEqual(check.summary, {
            key: "slack.connect.connected",
            params: { workspace: "Acme", user: "ada" },
          })
          yield* until(core.WatchDataSources(), (all) =>
            all.some((one) => one.id === LIVE && one.live),
          )
          yield* until(core.WatchCatalog(), (it) =>
            it.launchables.some(({ subject }) => subject.name === "follow-channel"),
          )
          assert.deepStrictEqual(
            (yield* sandbox.ListCues())
              .filter((cue) => cue.plugin === "slack")
              .map((cue) => cue.name)
              .sort(),
            [
              "burst",
              "empty",
              "hostile-message",
              "i-answer-elsewhere",
              "many",
              "mentioned",
              "message",
              "message-deleted",
              "message-during-a-run",
              "not-a-member",
              "other-account",
              "scope-missing",
              "second-daive",
              "socket-drops",
              "thread-replied",
              "token-revoked",
              "unanswered",
            ],
          )

          // Someone waits for me, until I answer from Slack.
          yield* happen("slack/mentioned")
          const { waiting } = yield* until(slack.WatchFeed(), (one) => one.waiting.length === 1)
          assert.strictEqual(waiting[0]?.channel, "C0BACKEND")
          yield* happen("slack/i-answer-elsewhere")
          yield* until(slack.WatchFeed(), (one) => one.waiting.length === 0)
          yield* until(core.WatchEvents({ filter: { owner: "slack" } }), ({ events }) =>
            events.some((one) => one.name === "slack.thread.answered"),
          )

          // A burst in the channel I follow: one brief, one reply, and I am told of it once.
          const sight = (yield* ruleOnce(() => true))?.sight
          if (sight == null) return yield* Effect.die(new Error("no sight"))
          // What I say yes to names the channel: its condition holds the id of a target.
          const kinds = yield* until(core.WatchEventKinds(), (all) =>
            all.some((one) => one.name === sight.on[0]),
          )
          const kind = kinds.find((one) => one.name === sight.on[0])?.ids?.channel ?? ""
          const named = yield* until(
            core.WatchTargets({ refs: [{ kind, id: INCIDENTS }] }),
            () => true,
          )
          assert.deepStrictEqual(
            named.map((one) => (one._tag === "Found" ? one.snapshot.label : one._tag)),
            ["#incidents"],
          )
          yield* core.AllowAlone({ owner: "slack", rule: INCIDENTS, seen: seenOf(sight) })
          yield* happen("slack/burst")
          yield* ruleOnce((one) => (one.held ?? 0) >= 20)
          yield* happen("core/clock", { by: "2 minutes" })
          const { watches } = yield* until(slack.WatchWatches(), (it) =>
            it.watches.some((one) => one.replies.length > 0),
          )
          const [watch] = watches
          assert.include(watch?.brief?.text, "going down since the rollback")
          const notices = yield* told((all) => all.length > 0)
          assert.deepStrictEqual(
            notices.map(({ kind, title, href }) => ({ kind, title, href })),
            [
              {
                kind: "replyProposed",
                title: {
                  key: "slack.told.proposed.title",
                  params: { count: 1, channel: "incidents" },
                },
                href: `/p/slack/channel/${INCIDENTS}`,
              },
            ],
            "nothing of who mentioned me, nor of who replied, until I turn them on",
          )

          // Corrected, then sent: once.
          assert.deepStrictEqual(yield* taken, [])
          const proposal = watch?.replies[0]?.id ?? ""
          yield* slack.SendReply({ thread: THREAD, body: "No: it stops at once.", proposal })
          yield* until(slack.WatchWatches(), (it) =>
            it.watches.some((one) => one.replies.some(({ state }) => state === "sent")),
          )
          const sent = (yield* taken).map((one) => one.body as Readonly<Record<string, unknown>>)
          assert.deepStrictEqual(
            sent.map(({ channel, thread_ts, text }) => ({ channel, thread_ts, text })),
            [
              {
                channel: INCIDENTS,
                thread_ts: EXPORT_THREAD.ts,
                text: "No: it stops at once.",
              },
            ],
          )

          // The reading ended well: neither its run nor its session tells me so.
          const runs = yield* until(core.WatchRuns({ limit: 10 }), (all) =>
            all.some(
              ({ launchedBy, status }) => launchedBy._tag === "Rule" && status === "succeeded",
            ),
          )
          assert.isNotEmpty(runs)
          const all = yield* until(core.WatchNotifications(), () => true)
          assert.deepStrictEqual(
            all.filter((one) => one.source === "core").map((one) => one.kind),
            [],
          )

          // Turned on, I am told who asks me something: by the channel alone.
          yield* turnOn(["mentioned", "replied"])
          yield* happen("slack/mentioned", { channel: "C0GLOBEX" })
          const [mention] = yield* told((all) => all.length === 2)
          assert.deepStrictEqual(mention?.title, {
            key: "slack.told.mentioned.title",
            params: { channel: "acme-globex" },
          })
          yield* happen("slack/thread-replied")
          const [replied] = yield* told((all) => all.length === 3)
          assert.strictEqual(replied?.kind, "replied")

          // A thread nobody asks me anything in is Claude's to read once I open its link.
          const feed = yield* until(slack.WatchFeed(), () => true)
          yield* happen("slack/message", { text: "The word is quince." })
          const { messages } = yield* until(
            slack.WatchFeed(),
            (one) => one.messages.length > feed.messages.length,
          )
          const said = messages.find((one) => one.text.includes("quince"))
          const link = `https://acme.slack.com/archives/${said?.channel}/p${said?.ts.replace(".", "")}`
          const id = yield* slack.OpenThread({ link })
          yield* until(core.WatchTargets({ refs: [{ kind: "slack.thread", id }] }), (all) =>
            all.some((one) => one._tag === "Found"),
          )

          // The connection is cut: it opens again.
          const openSince = (since: number) =>
            Effect.map(
              until(core.WatchChannels(), (all) =>
                all.some(
                  (one) => one.id === SOCKET_ID && one.state === "open" && one.since > since,
                ),
              ),
              (all) => all.find((one) => one.id === SOCKET_ID)?.since ?? 0,
            )
          const opened = yield* openSince(0)
          yield* happen("slack/socket-drops")
          yield* openSince(opened)

          // I stop: the brief, the replies and the automation are gone.
          yield* slack.RemoveWatch({ channel: INCIDENTS })
          yield* until(core.WatchAutomations(), ({ rules }) =>
            rules.every((one) => one.owner !== "slack"),
          )
          const left = yield* filesOf(home)
          assert.isFalse(left.some(({ path }) => path.startsWith("data/slack/watches/")))
        }).pipe(
          Effect.scoped,
          Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "follow" })),
        )
      }).pipe(Effect.scoped),
    90_000,
  )
})
