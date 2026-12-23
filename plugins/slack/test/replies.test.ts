import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { Allow, Deny, dataSourceId, ME_GRANT, type Session } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { EXPORT_THREAD } from "../src/sandbox/world.ts"
import { LIVE_KEY, SlackPlugin, type WatchReply } from "../src/shared/index.ts"
import { follow, temporaryHome, watchOf } from "./home.ts"

/**
 * What leaves for Slack, by the sandbox of `examples/slack`: a reply I send from a page, as its field
 * shows it, and one of Claude's in a session of mine, as its card shows it. Once each, or not at all.
 */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const INCIDENTS = EXPORT_THREAD.channel
const THREAD = `${INCIDENTS}:${EXPORT_THREAD.ts}`

const proposed = (id: string): WatchReply => ({
  id,
  thread: THREAD,
  body: "No: a second export stops at once.",
  why: "Ana asks.",
  at: Date.now(),
  state: "proposed",
})

const setup = Effect.gen(function* () {
  const core = yield* coreClient
  const sandbox = yield* sandboxClient
  const slack = yield* pluginClient(SlackPlugin)
  const sessions = yield* HeldSessions
  yield* until(core.WatchDataSources(), (all) => all.some((one) => one.id === LIVE && one.live))
  const happen = (cue: string, args: Record<string, unknown> = {}) =>
    sandbox.Happen({ cue: `slack/${cue}`, args })
  /** What the fake Slack took, as it left. */
  const taken = Effect.map(sandbox.ListFakeWrites({ plugin: "slack" }), (all) =>
    all.map((one) => one.body),
  )
  /** The key of why `reply` did not leave. */
  const refused = (reply: Parameters<typeof slack.SendReply>[0]) =>
    Effect.map(Effect.flip(slack.SendReply(reply)), (error) =>
      error._tag === "Refused" ? textKeyOf(error.message) : error._tag,
    )
  /** The thread of the last message that names me. */
  const asked = Effect.gen(function* () {
    yield* happen("mentioned")
    const { waiting } = yield* until(slack.WatchFeed(), (one) => one.waiting.length > 0)
    return waiting[0]?.id ?? ""
  })
  const reply = (is: (one: WatchReply) => boolean) =>
    until(slack.WatchWatches(), ({ watches }) =>
      watches.some((one) => one.channel === INCIDENTS && one.replies.some(is)),
    )
  /** I no longer let Daive post. */
  const forbid = Effect.gen(function* () {
    const { url } = yield* until(slack.WatchSlack(), (one) => one.writes)
    yield* core.SetPluginSettings({ plugin: "slack", values: { url, allowWrites: false } })
    yield* until(slack.WatchSlack(), (one) => !one.writes)
  })
  return { core, sandbox, slack, sessions, happen, taken, refused, asked, reply, forbid }
})

const inSandbox = <A, E>(
  body: (parts: Effect.Success<typeof setup>) => Effect.Effect<A, E>,
  replies: ReadonlyArray<WatchReply> = [],
) =>
  Effect.gen(function* () {
    const home = yield* temporaryHome
    yield* follow(home, watchOf(INCIDENTS, { replies }))
    yield* Effect.flatMap(setup, body).pipe(
      Effect.scoped,
      Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })),
    )
  }).pipe(Effect.scoped)

const leaves = (thread: string, text: string) => {
  const [channel, thread_ts] = thread.split(":")
  return { channel, thread_ts, text, parse: "none", unfurl_links: false, unfurl_media: false }
}

describe("a reply I send from Daive", () => {
  it.live(
    "leaves once, as I corrected it, and is no longer proposed",
    () =>
      inSandbox(
        ({ slack, taken, refused, reply }) =>
          Effect.gen(function* () {
            yield* reply((one) => one.state === "proposed")
            const mine = {
              thread: THREAD,
              body: "No & never: <!here> <@U0ANA>, see <https://acme.example|this>.",
              proposal: "r1",
            }
            // Pressed on two pages at once.
            const both = yield* Effect.all(
              [0, 1].map(() => Effect.result(slack.SendReply(mine))),
              {
                concurrency: "unbounded",
              },
            )
            assert.deepStrictEqual(both.map((one) => one._tag).sort(), ["Failure", "Success"])
            const text =
              "No &amp; never: &lt;!here&gt; &lt;@U0ANA&gt;, see &lt;https://acme.example|this&gt;."
            assert.deepStrictEqual(yield* taken, [leaves(THREAD, text)])

            // It stays as sent, and shows in the thread as mine, once.
            yield* reply((one) => one.id === "r1" && one.state === "sent")
            assert.strictEqual(yield* refused(mine), "slack.write.done")
            assert.strictEqual(yield* refused({ ...mine, proposal: "r2" }), "slack.write.done")
            const feed = yield* until(slack.WatchFeed(), (one) =>
              one.messages.some((message) => message.mine),
            )
            const heard = feed.messages.filter((one) => one.thread === THREAD && one.mine)
            assert.deepStrictEqual(
              heard.map((one) => [one.text, one.bot]),
              [[text, false]],
            )
            assert.lengthOf(yield* taken, 1)
          }),
        [proposed("r1")],
      ),
    60_000,
  )

  it.live(
    "answers who waits for me, wherever I am, and is known as Daive's own",
    () =>
      inSandbox(({ core, slack, asked, taken }) =>
        Effect.gen(function* () {
          const thread = yield* asked
          assert.match(thread, /^C0BACKEND:/)
          yield* slack.SendReply({ thread, body: "I did." })
          assert.deepStrictEqual(yield* taken, [leaves(thread, "I did.")])
          yield* until(slack.WatchFeed(), (one) => one.waiting.length === 0)
          const { events } = yield* until(core.WatchEvents({ filter: {} }), (all) =>
            all.events.some((one) => one.name === "slack.thread.answered"),
          )
          const answered = events.find((one) => one.name === "slack.thread.answered")
          assert.strictEqual(answered?.scope?.byDaive, true)
        }),
      ),
    60_000,
  )

  it.live(
    "is never sent again when Slack does not answer: the thread says whether it left",
    () =>
      inSandbox(
        ({ sandbox, slack, asked, happen, taken, refused, reply }) =>
          Effect.gen(function* () {
            const thread = yield* asked
            yield* happen("unanswered", { how: "kept" })
            yield* slack.SendReply({ thread, body: "I did, in <October>." })
            assert.lengthOf(yield* taken, 1)
            yield* until(slack.WatchFeed(), (one) => one.waiting.length === 0)

            yield* happen("unanswered", { how: "lost" })
            yield* reply((one) => one.state === "proposed")
            const again = { thread: THREAD, body: "Not at all.", proposal: "r1" }
            assert.strictEqual(yield* refused(again), "slack.write.unknown")
            assert.lengthOf(yield* taken, 1)
            // Still there for me to send, once I looked.
            yield* reply((one) => one.id === "r1" && one.state === "proposed")
            yield* happen("unanswered", { how: "no" })
            yield* slack.SendReply(again)
            assert.lengthOf(yield* taken, 2)
            const asks = (yield* sandbox.ListFakeWrites({ plugin: "slack" })).map((one) => one.kind)
            assert.deepStrictEqual(asks, ["chat.postMessage", "chat.postMessage"])
          }),
        [proposed("r1")],
      ),
    60_000,
  )

  it.live(
    "is not said to be missing when Slack kept it otherwise than I typed it",
    () =>
      inSandbox(
        ({ happen, taken, refused, reply }) =>
          Effect.gen(function* () {
            yield* reply((one) => one.state === "proposed")
            yield* happen("unanswered", { how: "kept" })
            const mine = { thread: THREAD, body: "Done \u{1F44D}", proposal: "r1" }
            assert.strictEqual(yield* refused(mine), "slack.write.meanwhile")
            assert.lengthOf(yield* taken, 1)
          }),
        [proposed("r1")],
      ),
    60_000,
  )

  it.live(
    "leaves from the account Daive shows, or not at all",
    () =>
      inSandbox(({ slack, happen, taken, refused }) =>
        Effect.gen(function* () {
          const mine = { thread: THREAD, body: "Not at all." }
          yield* until(slack.WatchSlack(), (one) => one.who?.me.name === "ada")
          yield* happen("other-account", { unread: true })
          assert.strictEqual(yield* refused(mine), "slack.write.otherAccount")
          assert.deepStrictEqual(yield* taken, [])
          // Read again, Daive shows the other one: it is theirs that leaves.
          yield* happen("other-account")
          yield* until(slack.WatchSlack(), (one) => one.who?.me.name === "leo")
          yield* slack.SendReply(mine)
          assert.lengthOf(yield* taken, 1)
        }),
      ),
    60_000,
  )

  it.live(
    "does not leave when it may not, and says why",
    () =>
      inSandbox(({ asked, happen, taken, refused, forbid }) =>
        Effect.gen(function* () {
          const thread = yield* asked
          for (const [reply, why] of [
            [{ thread, body: "  \n" }, "slack.write.empty"],
            [{ thread, body: "On it.\u{E0044}\u{E0042}" }, "slack.write.unseen"],
            [{ thread, body: "<".repeat(1_001) }, "slack.write.tooLong"],
            [{ thread: "D0ANA:1766484000.000100", body: "Hi." }, "slack.thread.unseen"],
            [{ thread: "C0RANDOM:1766484000.000100", body: "Hi." }, "slack.thread.unseen"],
            [{ thread: "C0BACKEND:1766484000.000100", body: "Hi." }, "slack.thread.unseen"],
          ] as const) {
            assert.strictEqual(yield* refused(reply), why)
          }
          yield* happen("scope-missing", { scope: "chat:write" })
          assert.strictEqual(yield* refused({ thread, body: "Hi." }), "slack.scope.missing")
          yield* forbid
          assert.strictEqual(yield* refused({ thread, body: "Hi." }), "slack.write.off")
          assert.deepStrictEqual(yield* taken, [])
        }),
      ),
    60_000,
  )
})

describe("a reply Claude posts in a session of mine", () => {
  it.live(
    "waits on a card that shows its very text, then leaves once",
    () =>
      inSandbox(({ core, sandbox, slack, sessions, asked, happen, taken, forbid }) =>
        Effect.gen(function* () {
          const thread = yield* asked
          const { home } = yield* sandbox.ListSandboxInfo()
          const { id } = yield* sessions.create({
            grant: ME_GRANT,
            cwd: home,
            permissionMode: "auto",
            tools: ["slack_post_reply"],
          })
          const call = (input: Readonly<Record<string, string>>) =>
            core.SendToSession({ id, text: `call slack_post_reply ${JSON.stringify(input)}` })
          const waiting = until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === id && one.pending.length > 0),
          ).pipe(Effect.map((all) => all.find((one) => one.id === id)?.pending[0]))
          /** What was said by the end of the turn `count`. */
          const turns = (count: number) => {
            let finished = 0
            return core.WatchSession({ id }).pipe(
              Stream.takeUntil(
                ({ event }) => event._tag === "TurnFinished" && ++finished === count,
              ),
              Stream.map(({ event }) =>
                event._tag !== "UserMessage" && "text" in event ? String(event.text) : "",
              ),
              Stream.runCollect,
              Effect.map((said) => [...said].join("\n")),
              Effect.timeout("20 seconds"),
            )
          }
          const text = "Yes <@U0ANA>, a second run stops at once."

          yield* call({ thread, text })
          const card = yield* waiting
          assert.strictEqual(card?.preview?.operation, "slack.post_reply")
          assert.strictEqual(card?.preview?.text, text)
          // Slack reads no Markdown: the card is not to either, or it would hide some of it.
          assert.isTrue(card?.preview?.plain)
          assert.deepStrictEqual(
            card?.preview?.facts.map((one) => [textKeyOf(one.label), one.value]),
            [
              ["slack.write.seenBy", "#backend"],
              [
                "slack.read.thread.thread",
                `https://acme.slack.com/archives/${thread.replace(":", "/p").replace(".", "")}`,
              ],
              ["slack.write.as", "ada"],
            ],
          )
          const answer = (decision: Allow | Deny) =>
            Effect.flatMap(waiting, (one) =>
              core.AnswerPermission({ id, requestId: one?.id ?? "", decision }),
            )
          yield* answer(new Deny({ reason: "" }))
          yield* turns(1)
          assert.deepStrictEqual(yield* taken, [])

          yield* call({ thread, text })
          yield* answer(new Allow({ always: true }))
          yield* turns(2)
          const left = leaves(thread, "Yes &lt;@U0ANA&gt;, a second run stops at once.")
          assert.deepStrictEqual(yield* taken, [left])

          // Answered, the thread waits for me no more: Claude neither reads nor writes there.
          yield* call({ thread, text })
          assert.include(yield* turns(3), "No reply may be posted in this thread")
          assert.deepStrictEqual(yield* taken, [left])

          // The card names ada, and the token becomes leo's while it waits.
          const followed = { thread: THREAD, text }
          yield* call(followed)
          yield* waiting
          yield* happen("other-account")
          yield* until(slack.WatchSlack(), (one) => one.who?.me.name === "leo")
          yield* answer(new Allow({ always: false }))
          assert.include(yield* turns(4), "no longer that of the account")
          assert.deepStrictEqual(yield* taken, [left])
          yield* happen("other-account", { user: "U0ADA" })
          yield* until(slack.WatchSlack(), (one) => one.who?.me.name === "ada")

          // Forbidden while the card waits: my yes comes too late.
          const other = yield* asked
          yield* call({ thread: other, text })
          yield* waiting
          yield* forbid
          yield* answer(new Allow({ always: false }))
          assert.include(yield* turns(5), "the person did not allow it")
          assert.deepStrictEqual(yield* taken, [left])
        }),
      ),
    60_000,
  )
})
