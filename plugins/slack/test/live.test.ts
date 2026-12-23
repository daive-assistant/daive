import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  type ChannelStatus,
  channelId,
  type DataSourceStatus,
  dataSourceId,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, type Layer, type Scope } from "effect"
import { ASKED_KEY } from "../src/sandbox/world.ts"
import { type Feed, LIVE_KEY, SlackPlugin, SOCKET } from "../src/shared/index.ts"
import { filesOf, follow, temporaryHome, watchOf } from "./home.ts"

/**
 * What happens in Slack, as it happens: the sandbox of the example, its fake Slack speaking on a
 * real WebSocket.
 */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)
const SOCKET_ID = channelId("slack", SOCKET)

const setup = Effect.gen(function* () {
  const sandbox = yield* sandboxClient
  const core = yield* coreClient
  const slack = yield* pluginClient(SlackPlugin)

  const channel = (when: (status: ChannelStatus) => boolean) =>
    until(core.WatchChannels(), (all) => all.some((one) => one.id === SOCKET_ID && when(one))).pipe(
      Effect.map((all) => all.find((one) => one.id === SOCKET_ID) as ChannelStatus),
    )
  const source = (when: (status: DataSourceStatus) => boolean) =>
    until(core.WatchDataSources(), (all) => all.some((one) => one.id === LIVE && when(one))).pipe(
      Effect.map((all) => all.find((one) => one.id === LIVE) as DataSourceStatus),
    )
  const feed = (when: (feed: Feed) => boolean, within: `${number} seconds` = "20 seconds") =>
    until(slack.WatchFeed(), when, within)
  const happen = (cue: string, args?: Record<string, unknown>) =>
    sandbox.Happen({ cue: `slack/${cue}`, ...(args === undefined ? {} : { args }) })
  /** The events of the threads, the first first, once there are `count` of them. */
  const events = (count: number) =>
    until(core.WatchEvents({ filter: {} }), (one) => ofThreads(one).length >= count).pipe(
      Effect.map(ofThreads),
    )
  /** The messages told of the channels I follow, the first first, once there are `count`. */
  const told = (count: number) =>
    until(core.WatchEvents({ filter: {} }), (one) => ofChannels(one).length >= count).pipe(
      Effect.map(ofChannels),
    )
  /** The channel `id` is one I follow, and it is known to be. */
  const isFollowed = (id: string) =>
    until(core.WatchTargets({ refs: [{ kind: "slack.channel", id }] }), (all) =>
      all.every((one) => one._tag === "Found"),
    )
  const readAgain = core.RefreshDataSource({ id: LIVE })
  /** Slack's Web API answers 500 to everything, its live connection still open. */
  const fault = sandbox.SetFault({
    fault: {
      _tag: "Remote",
      plugin: "slack",
      latencyMs: 0,
      error: { _tag: "Status", status: 500, retryAfterSeconds: null },
    },
  })
  const repaired = sandbox.ClearFault({ fault: { _tag: "Remote", plugin: "slack" } })
  /** Read since the live connection opened: what is said from now on is news. */
  const live = source((one) => one.live && one.state === "ok")
  return {
    channel,
    source,
    feed,
    happen,
    events,
    told,
    isFollowed,
    readAgain,
    fault,
    repaired,
    live,
  }
})

const ofThreads = ({
  events,
}: {
  readonly events: ReadonlyArray<{
    readonly name: string
    readonly data: unknown
    readonly entity?: { readonly id: string } | null | undefined
  }>
}) =>
  events
    .filter((one) => one.name.startsWith("slack.thread."))
    .map((one) => ({ name: one.name, data: one.data, thread: one.entity?.id }))
    .toReversed()

const ofChannels = ({
  events,
}: {
  readonly events: ReadonlyArray<{ readonly name: string; readonly data: unknown }>
}) =>
  events
    .filter((one) => one.name === "slack.channel.message")
    .map((one) => one.data as Readonly<Record<string, unknown>>)
    .toReversed()

/** The sandbox, on a home the test may look into. */
const inSandbox = <A, E>(
  body: (
    home: string,
  ) => Effect.Effect<A, E, Layer.Success<ReturnType<typeof SandboxTestApp>> | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const home = yield* temporaryHome
    yield* body(home).pipe(
      Effect.scoped,
      Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })),
    )
  }).pipe(Effect.scoped)

/** How many times each method of the fake's Web API was asked. */
const askedIn = (home: string) =>
  Effect.map(
    filesOf(home),
    (files) => files.find((one) => one.path === `fakes/slack/${ASKED_KEY}.json`)?.text,
  )

describe("what happens in Slack", () => {
  it.live(
    "is shown in under 2 seconds, once, by the names of who wrote and where",
    () =>
      inSandbox(() =>
        Effect.gen(function* () {
          const { feed, happen, live } = yield* setup
          yield* live
          const at = Date.now()
          yield* happen("message", { text: "The import is done.", twice: true })
          const shown = yield* feed((one) => one.messages.length > 0, "2 seconds")
          assert.isBelow(Date.now() - at, 2_000)
          const [message] = shown.messages
          assert.deepInclude(message, {
            channel: "C0BACKEND",
            from: "U0LEO",
            text: "The import is done.",
            forMe: null,
            mine: false,
            reply: false,
          })
          assert.deepStrictEqual(shown.channels, {
            C0BACKEND: { name: "backend", private: false, shared: false, followed: false },
          })
          const named = yield* feed((one) => one.people.U0LEO !== undefined)
          assert.strictEqual(named.people.U0LEO, "Léo Martin")

          // One from where I am not is dropped: only the one after it comes.
          yield* happen("not-a-member")
          yield* happen("message", { text: "And the export." })
          const both = yield* feed((one) => one.messages.length > 1)
          assert.deepStrictEqual(
            both.messages.map((one) => one.text),
            ["And the export.", "The import is done."],
          )
          assert.deepStrictEqual(both.waiting, [])

          yield* happen("message-deleted")
          yield* feed((one) => one.messages.length === 1)
        }),
      ),
    60_000,
  )

  it.live(
    "waits for me when it names me or replies to me, until I answer from anywhere",
    () =>
      inSandbox(() =>
        Effect.gen(function* () {
          const { feed, happen, live, events } = yield* setup
          yield* live
          yield* happen("mentioned")
          const asked = yield* feed((one) => one.waiting.length === 1)
          assert.strictEqual(asked.messages[0]?.forMe, "mentioned")
          const mentioned = asked.waiting[0]?.id

          yield* happen("i-answer-elsewhere")
          const answered = yield* feed((one) => one.waiting.length === 0)
          assert.isTrue(answered.messages[0]?.mine)

          // In a thread I wrote in, here the last one.
          yield* happen("thread-replied")
          const replied = yield* feed((one) => one.waiting.length === 1)
          assert.strictEqual(replied.messages[0]?.forMe, "replied")
          assert.strictEqual(replied.waiting[0]?.id, mentioned)

          assert.deepStrictEqual(yield* events(3), [
            {
              name: "slack.thread.mentioned",
              data: { from: "U0ANA", private: false },
              thread: mentioned,
            },
            {
              name: "slack.thread.answered",
              data: { from: "U0ANA", private: false },
              thread: mentioned,
            },
            {
              name: "slack.thread.replied",
              data: { from: "U0LEO", private: false },
              thread: mentioned,
            },
          ])
        }),
      ),
    60_000,
  )

  it.live(
    "costs Slack no request, ten new threads in a row, and each is told",
    () =>
      inSandbox((home) =>
        Effect.gen(function* () {
          const { feed, happen, live, events, source } = yield* setup
          yield* live
          // Who writes is asked for once.
          yield* happen("mentioned")
          yield* feed((one) => one.people.U0ANA !== undefined)
          yield* events(1)
          const before = yield* askedIn(home)
          for (let n = 0; n < 10; n++) yield* happen("mentioned", { text: `question ${n}` })
          assert.lengthOf((yield* feed((one) => one.waiting.length === 11)).messages, 11)
          assert.lengthOf(new Set((yield* events(11)).map((one) => one.thread)), 11)
          assert.isTrue((yield* source((one) => one.state === "ok")).live)
          assert.strictEqual(yield* askedIn(home), before)
        }),
      ),
    60_000,
  )

  it.live(
    "comes back after a cut, and says when another Daive takes some of it",
    () =>
      inSandbox(() =>
        Effect.gen(function* () {
          const { feed, happen, live, channel } = yield* setup
          yield* live
          const { since } = yield* channel((one) => one.state === "open")
          yield* happen("socket-drops")
          yield* channel((one) => one.state === "open" && one.since > since)
          yield* happen("message")
          yield* feed((one) => one.messages.length === 1)

          yield* happen("second-daive")
          const shared = yield* channel((one) => one.state === "shared")
          assert.isNull(shared.message)
          yield* happen("message")
          yield* feed((one) => one.messages.length === 2)
        }),
      ),
    60_000,
  )

  it.live(
    "is still waiting for me once Daive is started again, and is not told twice",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome
        const app = () => SandboxTestApp({ project: PROJECT, home, seed: "ready", vault: "file" })
        const before = yield* Effect.gen(function* () {
          const { feed, happen, live, events } = yield* setup
          yield* live
          yield* happen("mentioned")
          const { waiting } = yield* feed((one) => one.people.U0ANA !== undefined)
          yield* events(1)
          return waiting
        }).pipe(Effect.scoped, Effect.provide(app()))
        assert.lengthOf(before, 1)
        yield* Effect.gen(function* () {
          const { feed, live, events, happen } = yield* setup
          yield* live
          const again = yield* feed(() => true)
          assert.deepStrictEqual([again.waiting, again.messages], [before, []])
          yield* happen("i-answer-elsewhere")
          yield* feed((one) => one.waiting.length === 0)
          assert.deepStrictEqual(
            (yield* events(2)).map((one) => one.name),
            ["slack.thread.mentioned", "slack.thread.answered"],
          )
        }).pipe(Effect.scoped, Effect.provide(app()))
      }).pipe(Effect.scoped),
    60_000,
  )

  it.live(
    "misses nothing of a channel I follow while the connection is cut, and tells it once",
    () =>
      inSandbox((home) =>
        Effect.gen(function* () {
          const { feed, happen, live, told, channel, isFollowed, readAgain } = yield* setup
          yield* live
          // Written before I follow it: nothing to tell.
          yield* happen("message", { channel: "C0INCIDENTS", text: "Before." })
          yield* feed((one) => one.messages.length === 1)
          yield* follow(home, watchOf("C0INCIDENTS"))
          yield* isFollowed("C0INCIDENTS")
          yield* readAgain

          yield* happen("message", { channel: "C0INCIDENTS", text: "Heard." })
          const [heard] = (yield* feed((one) => one.messages.length === 2)).messages
          assert.deepStrictEqual(yield* told(1), [
            {
              channel: "C0INCIDENTS",
              thread: heard?.thread,
              from: "U0LEO",
              mine: false,
              bot: false,
              for_me: false,
            },
          ])

          // What Slack never says: a message, a reply in a thread of before, and one elsewhere.
          const unheard = { channel: "C0INCIDENTS", unheard: true }
          yield* happen("message", { ...unheard, text: "Missed, <@U0ADA>." })
          yield* happen("message", {
            ...unheard,
            text: "A reply missed.",
            thread: heard?.ts,
            from: "U0ANA",
          })
          yield* happen("message", { unheard: true, text: "Elsewhere." })
          const { since } = yield* channel((one) => one.state === "open")
          yield* happen("socket-drops")
          yield* channel((one) => one.state === "open" && one.since > since)
          const back = yield* feed((one) => one.messages.length === 4)
          assert.deepStrictEqual(
            back.messages.map((one) => one.text),
            ["A reply missed.", "Missed, <@U0ADA>.", "Heard.", "Before."],
          )
          assert.lengthOf(back.waiting, 1)
          const all = yield* told(3)
          assert.deepStrictEqual(
            all.map((one) => [one.from, one.for_me]),
            [
              ["U0LEO", false],
              ["U0LEO", true],
              ["U0ANA", false],
            ],
          )
          // Read again, it is told no more; what comes next is.
          yield* readAgain
          yield* happen("message", { channel: "C0INCIDENTS", text: "Next." })
          assert.lengthOf(yield* told(4), 4)
          yield* readAgain
          assert.lengthOf(yield* told(4), 4)
        }),
      ),
    60_000,
  )

  it.live(
    "is still told when Slack did not answer a read for a moment",
    () =>
      inSandbox(() =>
        Effect.gen(function* () {
          const { happen, live, events, readAgain, fault, repaired, source } = yield* setup
          yield* live
          yield* fault
          yield* readAgain
          assert.isNull((yield* source(() => true)).failingSince)
          // A thread the store does not hold yet has the source read whole, though Slack fails.
          yield* happen("mentioned")
          assert.lengthOf(yield* events(1), 1)
          yield* repaired
          yield* happen("i-answer-elsewhere")
          assert.lengthOf(yield* events(2), 2)
        }),
      ),
    60_000,
  )

  it.live(
    "reads what was written in a channel I follow while Daive was stopped",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome
        yield* follow(home, watchOf("C0BACKEND"))
        const app = () => SandboxTestApp({ project: PROJECT, home, seed: "ready", vault: "file" })
        yield* Effect.gen(function* () {
          const { happen, live, told, isFollowed, feed } = yield* setup
          yield* live
          yield* isFollowed("C0BACKEND")
          yield* happen("mentioned")
          yield* happen("i-answer-elsewhere")
          yield* feed((one) => one.messages.length === 2 && one.waiting.length === 0)
          assert.lengthOf(yield* told(2), 2)
          yield* happen("message", { unheard: true, text: "While it was stopped." })
        }).pipe(Effect.scoped, Effect.provide(app()))
        yield* Effect.gen(function* () {
          const { live, told, feed, events } = yield* setup
          yield* live
          const all = yield* told(3)
          assert.deepStrictEqual(
            all.map((one) => [one.from, one.mine]),
            [
              ["U0ANA", false],
              ["U0ADA", true],
              ["U0LEO", false],
            ],
          )
          // What was heard before is shown again, and waits for me no more than it did.
          const again = yield* feed((one) => one.messages.length > 0)
          assert.strictEqual(again.messages[0]?.text, "While it was stopped.")
          assert.deepStrictEqual(again.waiting, [])
          assert.lengthOf(yield* events(2), 2)
        }).pipe(Effect.scoped, Effect.provide(app()))
      }).pipe(Effect.scoped),
    60_000,
  )
})
