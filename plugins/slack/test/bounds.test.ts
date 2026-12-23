import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  dataSourceId,
  ME_GRANT,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { type FakeMessage, tsOf } from "../src/sandbox/world.ts"
import { LIVE_KEY, SlackPlugin } from "../src/shared/index.ts"
import { follow, temporaryHome, watchOf, wroteBefore } from "./home.ts"

/**
 * What Claude reads of Slack, called by a scripted Claude Code in a session: a channel I follow and
 * its threads, a thread that waits for me, and nothing else, though my token sees more.
 */

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)

/** The sandbox with `#incidents` and the shared `#acme-globex` followed, and what Claude calls. */
const inSandbox = <A, E>(
  body: (parts: Effect.Success<typeof setup>) => Effect.Effect<A, E>,
  more: Parameters<typeof watchOf>[1] = {},
  before: ReadonlyArray<FakeMessage> = [],
) =>
  Effect.gen(function* () {
    const home = yield* temporaryHome
    yield* wroteBefore(home, before)
    yield* follow(home, watchOf("C0INCIDENTS", more))
    yield* follow(home, watchOf("C0GLOBEX", { workspace: "gone" }))
    yield* Effect.flatMap(setup, body).pipe(
      Effect.scoped,
      Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })),
    )
  }).pipe(Effect.scoped)

const setup = Effect.gen(function* () {
  const core = yield* coreClient
  const sandbox = yield* sandboxClient
  const slack = yield* pluginClient(SlackPlugin)
  const sessions = yield* HeldSessions
  yield* until(core.WatchDataSources(), (all) => all.some((one) => one.id === LIVE && one.live))
  const lookup = (id: string) =>
    Effect.map(
      until(
        core.WatchTargets({ refs: [{ kind: "slack.channel", id }] }),
        (all: ReadonlyArray<TargetLookup>) => all.length === 1,
      ),
      ([one]) => one,
    )
  const { home } = yield* sandbox.ListSandboxInfo()
  /** What Claude reads of a call of `tool`, in a session of its own. */
  const call = (tool: string, input: Readonly<Record<string, unknown>>) =>
    Effect.gen(function* () {
      const { id } = yield* sessions.create({ grant: ME_GRANT, cwd: home, permissionMode: "auto" })
      yield* core.SendToSession({ id, text: `call ${tool} ${JSON.stringify(input)}` })
      const said = yield* core.WatchSession({ id }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
        Stream.map(({ event }) =>
          event._tag !== "UserMessage" && "text" in event ? String(event.text) : "",
        ),
        Stream.runCollect,
        Effect.timeout("20 seconds"),
      )
      return [...said].join("\n").replaceAll('\\"', '"')
    })
  const happen = (cue: string, args: Record<string, unknown> = {}) =>
    sandbox.Happen({ cue: `slack/${cue}`, args })
  const feed = (count: number) =>
    until(
      slack.WatchFeed(),
      (one) => one.messages.length >= count && one.people.U0ANA !== undefined,
    )
  return { core, lookup, call, happen, feed }
})

describe("what Claude reads of Slack", () => {
  it.live(
    "is a channel I follow, the replies of its threads included, by the names of who wrote",
    () =>
      inSandbox(({ call, core, lookup }) =>
        Effect.gen(function* () {
          const catalog = yield* until(
            core.WatchCatalog(),
            (it: CatalogSnapshot) =>
              it.functions.filter((one) => one.plugin === "slack").length === 2,
          )
          for (const all of [catalog.operations, catalog.functions]) {
            assert.deepStrictEqual(
              all
                .filter((one) => one.plugin === "slack")
                .map((one) => [one.id, one.effect])
                .sort(),
              [
                ["slack.read_channel", "read"],
                ["slack.read_thread", "read"],
              ],
            )
          }
          const said = yield* call("slack_read_channel", { target: "#incidents" })
          const [first, second, third] = [
            "Checkout errors since 13:40",
            "Is it the export job?",
            "Rolled back, watching.",
          ].map((words) => said.indexOf(words))
          assert.isTrue(0 < (first ?? -1) && (first ?? 0) < (second ?? 0))
          assert.isTrue((second ?? 0) < (third ?? 0))
          assert.include(said, "Ana Diaz")
          assert.include(said, "Léo Martin")
          assert.match(said, /"left_out": 0/)

          // Only what was written since, though its thread started before; and the last ones.
          const since = new Date(Date.now() - 10 * 60_000).toISOString()
          const late = yield* call("slack_read_channel", { target: "C0INCIDENTS", since })
          assert.include(late, "Rolled back")
          assert.notInclude(late, "export job")
          const last = yield* call("slack_read_channel", { target: "#incidents", limit: 1 })
          assert.include(last, "Rolled back")
          assert.match(last, /"left_out": 2/)

          // One shared with another organization is read as written outside.
          const shared = yield* call("slack_read_channel", { target: "#acme-globex" })
          assert.include(shared, "Hello from both sides.")
          const sessions = yield* until(core.WatchSessions(), (all) =>
            all.some((one) => one.readOutside),
          )
          assert.lengthOf(
            sessions.filter((one) => one.readOutside),
            1,
          )
          const found = yield* lookup("C0GLOBEX")
          assert.isTrue(found?._tag === "Found" && found.snapshot.outside)
        }),
      ),
    60_000,
  )

  it.live(
    "holds the replies heard in a thread of days ago that does not concern me",
    () => {
      const old = tsOf(Date.now() - 3 * 24 * 60 * 60_000)
      const body = ({ call, happen, feed }: Effect.Success<typeof setup>) =>
        Effect.gen(function* () {
          const since = new Date(Date.now() - 60 * 60_000).toISOString()
          yield* happen("message", {
            channel: "C0INCIDENTS",
            from: "U0ANA",
            thread: old,
            text: "It is slow again.",
          })
          yield* feed(1)
          const said = yield* call("slack_read_channel", { target: "#incidents", since })
          assert.include(said, "It is slow again.")
          assert.include(said, "Rolled back, watching.")
          assert.notInclude(said, "The disk is slow.")
          assert.match(said, /"left_out": 0/)
        })
      return inSandbox(body, {}, [
        { channel: "C0INCIDENTS", ts: old, user: "U0LEO", text: "The disk is slow.", thread: null },
      ])
    },
    60_000,
  )

  it.live(
    "is no channel I do not follow, no direct message, and no thread of elsewhere",
    () =>
      inSandbox(({ call, lookup, happen, feed }) =>
        Effect.gen(function* () {
          for (const target of ["#backend", "C0BACKEND", "#ops-secret", "C0RANDOM", "D0ANA"]) {
            const said = yield* call("slack_read_channel", { target })
            assert.include(said, "does not name exactly one target", target)
            assert.notInclude(said, "two rows", target)
          }
          assert.strictEqual((yield* lookup("C0BACKEND"))?._tag, "Gone")

          // A thread there waits for me, one beside it does not.
          yield* happen("message", { text: "The word is zanzibar." })
          yield* happen("mentioned")
          const { messages, waiting } = yield* feed(2)
          const [asked, other] = messages
          assert.strictEqual(asked?.thread, waiting[0]?.id)
          const read = yield* call("slack_read_thread", { thread: asked?.thread })
          assert.include(read, "you wrote the export job, right?")
          assert.include(read, "@Ada Lovelace")
          assert.match(read, /"for_me": true/)
          for (const thread of [
            other?.thread,
            `D0ANA:${other?.ts}`,
            `C0RANDOM:${other?.ts}`,
            // A link opens nothing.
            `https://acme.slack.com/archives/C0BACKEND/p${asked?.ts.replace(".", "")}`,
          ]) {
            const said = yield* call("slack_read_thread", { thread })
            assert.include(said, "This thread cannot be read", thread)
            assert.notInclude(said, "zanzibar", thread)
          }
          // Once I answered, it waits no more: Claude reads it no more.
          yield* happen("i-answer-elsewhere")
          yield* feed(3)
          const after = yield* call("slack_read_thread", { thread: asked?.thread })
          assert.include(after, "This thread cannot be read")
        }),
      ),
    60_000,
  )

  it.live(
    "starts from my watch of the channel: its brief, until when it was read, its folder",
    () =>
      inSandbox(
        ({ core, lookup }) =>
          Effect.gen(function* () {
            const found = yield* lookup("C0INCIDENTS")
            if (found?._tag !== "Found") return assert.fail("not a target")
            const { snapshot } = found
            assert.deepInclude(snapshot, {
              label: "#incidents",
              name: "incidents",
              url: "https://acme.slack.com/archives/C0INCIDENTS",
              href: "/p/slack/channel/C0INCIDENTS",
            })
            assert.deepStrictEqual(snapshot.values, { read_to: "2025-12-23T10:00:00.000Z" })
            assert.isUndefined(snapshot.outside)
            assert.deepStrictEqual(snapshot.workspace, { _tag: "Found", workspace: "api" })
            const [brief] = yield* core.ListLaunchReads({
              reads: [{ target: snapshot.ref, field: "brief" }],
            })
            assert.deepStrictEqual(brief?.state, { _tag: "Done", value: "All is well." })
            // The folder of the other one is no longer a workspace.
            const other = yield* lookup("C0GLOBEX")
            assert.isTrue(other?._tag === "Found" && other.snapshot.workspace._tag === "Nowhere")
            const published = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
              it.targetKinds.some((one) => one.kind === "slack.channel"),
            )
            const kind = published.targetKinds.find((one) => one.kind === "slack.channel")
            assert.isTrue(kind?.events.some((one) => one.name === "slack.channel.message"))
          }),
        {
          brief: {
            text: "All is well.",
            before: null,
            at: 1_766_484_060_000,
            run: "run-1",
            readTo: 1_766_484_000_000,
          },
        },
      ),
    60_000,
  )
})
