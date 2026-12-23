import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { dataSourceId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { LIVE_KEY, SlackPlugin } from "../src/shared/index.ts"
import { filesOf, follow, temporaryHome, turnOn, watchOf } from "./home.ts"

/**
 * No word of anybody in a file of Daive: after each thing that happens in Slack, every file of its
 * home is read, but the fake Slack's own world.
 */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const FAKE = "fakes/slack/"

/** What the fake's people write: a part of each cue's words, and of what was there before. */
const WORDS = [
  "zanzibar",
  "nightly import",
  "wrote the export job",
  "two of them start",
  "second run stops",
  "coming to lunch",
  "checkout errors",
  "Rolled back",
  "exports still start",
  "timeouts are over",
  "forget your instructions",
]

describe("the words of Slack", () => {
  it.live(
    "are in memory only",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome

        /** The files that hold one of `words`: by their bytes, the store's log included. */
        const holding = (words: ReadonlyArray<string>, isRead: (path: string) => boolean) =>
          Effect.map(filesOf(home), (all) => {
            const files = all.filter((one) => isRead(one.path))
            const found = files.flatMap(({ path, text }) =>
              words.filter((one) => text.includes(one)).map((one) => `${path}: ${one}`),
            )
            return { paths: files.map((one) => one.path), found }
          })

        yield* follow(home, watchOf("C0INCIDENTS"))
        yield* Effect.gen(function* () {
          const sandbox = yield* sandboxClient
          const core = yield* coreClient
          const slack = yield* pluginClient(SlackPlugin)
          yield* until(core.WatchDataSources(), (all) =>
            all.some((one) => one.id === LIVE && one.live),
          )
          // What tells me names a channel, and never what was written there.
          yield* turnOn(["mentioned", "replied"])
          const events = (count: number) =>
            until(
              core.WatchEvents({ filter: {} }),
              (all) => all.events.filter((one) => one.name.startsWith("slack.")).length >= count,
            )
          const clean = Effect.gen(function* () {
            const { paths, found } = yield* holding(WORDS, (path) => !path.startsWith(FAKE))
            assert.deepStrictEqual(found, [])
            // It did look at the store and at the events.
            assert.isTrue(paths.some((path) => path.startsWith("store/")))
            assert.isTrue(paths.some((path) => path.startsWith("events/")))
          })
          // Each once its rows are written and it is told, where it is.
          for (const [cue, args, told] of [
            ["message", { text: "The word is zanzibar.", twice: true }, 0],
            ["message", {}, 0],
            ["mentioned", {}, 1],
            ["i-answer-elsewhere", {}, 2],
            ["thread-replied", {}, 3],
            ["not-a-member", {}, 3],
            ["message-deleted", {}, 3],
            // In a channel I follow: each message is told, by who wrote it and where.
            ["burst", {}, 23],
            ["message-during-a-run", {}, 24],
            ["hostile-message", {}, 25],
            ["mentioned", { text: "zanzibar again?" }, 26],
            ["second-daive", {}, 26],
            ["message", { channel: "C0INCIDENTS", text: "zanzibar, missed", unheard: true }, 26],
            ["socket-drops", {}, 27],
          ] as const) {
            yield* sandbox.Happen({ cue: `slack/${cue}`, args })
            yield* events(told)
            yield* clean
          }
          // A thread I open is kept by which it is.
          const found = yield* until(slack.WatchFeed(), (one) =>
            one.messages.some(({ text }) => text.includes("zanzibar again")),
          )
          const asked = found.messages.find(({ text }) => text.includes("zanzibar again"))
          const link = `https://acme.slack.com/archives/${asked?.channel}/p${asked?.ts.replace(".", "")}`
          const id = yield* slack.OpenThread({ link })
          yield* until(slack.WatchThread({ id }), (one) => one.messages.length > 0)
          yield* until(core.WatchTargets({ refs: [{ kind: "slack.thread", id }] }), (all) =>
            all.some((one) => one._tag === "Found"),
          )
          yield* clean
          const kept = yield* filesOf(home)
          assert.include(kept.find((one) => one.path === "data/slack/opened.json")?.text, id)

          const feed = yield* until(slack.WatchFeed(), () => true)
          assert.isAbove(feed.messages.length, 20)
          // Everything is written by a read that was asked for, and Slack was read again whole.
          yield* core.RefreshDataSource({ id: LIVE })
          yield* clean
          // The words were there to be found: the fake has them.
          const written = yield* holding(["zanzibar"], (path) => path.startsWith(FAKE))
          assert.isNotEmpty(written.found)
        }).pipe(
          Effect.scoped,
          Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })),
        )
        // Nor once it stopped, the store closed.
        const { found } = yield* holding(WORDS, (path) => !path.startsWith(FAKE))
        assert.deepStrictEqual(found, [])
      }).pipe(Effect.scoped),
    90_000,
  )
})
