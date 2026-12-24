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
  isTextKey,
  ME_GRANT,
  type TargetLookup,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { type FakeMessage, tsOf } from "../src/sandbox/world.ts"
import { LIVE_KEY, SlackPlugin } from "../src/shared/index.ts"
import { filesOf, follow, openedBefore, temporaryHome, watchOf, wroteBefore } from "./home.ts"

/**
 * What Claude reads of Slack, called by a scripted Claude Code in a session: a channel I follow and
 * its threads, a thread that waits for me, one I opened, and nothing else, though my token sees more.
 */

const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)

/** The sandbox with `#incidents` and the shared `#acme-globex` followed, and what Claude calls. */
const inSandbox = <A, E>(
  body: (parts: Effect.Success<typeof setup>) => Effect.Effect<A, E>,
  more: Parameters<typeof watchOf>[1] = {},
  before: ReadonlyArray<FakeMessage> = [],
  opened: Parameters<typeof openedBefore>[1] = [],
) =>
  Effect.gen(function* () {
    const home = yield* temporaryHome
    yield* wroteBefore(home, before)
    yield* openedBefore(home, opened)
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
  const target = (id: string) =>
    Effect.map(
      core.ListTargets({ refs: [{ kind: "slack.thread", id }] }),
      ([one]): TargetLookup | undefined => one,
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
  return { core, home, slack, lookup, target, call, happen, feed }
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
              it.functions.filter((one) => one.plugin === "slack").length === 3,
          )
          for (const all of [catalog.operations, catalog.functions]) {
            assert.deepStrictEqual(
              all
                .filter((one) => one.plugin === "slack")
                .map((one) => [one.id, one.effect])
                .sort(),
              [
                ["slack.post_reply", "write"],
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
    "holds them still once Daive started again, long after they were heard",
    () =>
      Effect.gen(function* () {
        const home = yield* temporaryHome
        const now = Date.now()
        const old = tsOf(now - 3 * 24 * 60 * 60_000)
        const first = { channel: "C0INCIDENTS", ts: old, user: "U0LEO", thread: null }
        yield* wroteBefore(home, [{ ...first, text: "The disk is slow." }])
        yield* follow(home, watchOf("C0INCIDENTS"))
        const app = () => SandboxTestApp({ project: PROJECT, home, seed: "ready", vault: "file" })
        yield* Effect.gen(function* () {
          const { core, happen } = yield* setup
          const sandbox = yield* sandboxClient
          const reply = { channel: "C0INCIDENTS", from: "U0ANA", thread: old }
          yield* happen("message", { ...reply, text: "It is slow again." })
          yield* until(core.WatchEvents({ filter: {} }), ({ events }) =>
            events.some((one) => one.name === "slack.channel.message"),
          )
          yield* sandbox.Happen({ cue: "core/clock", args: { by: "3 hours" } })
          // The channel is read again from here on: what was said before is not.
          yield* core.RefreshDataSource({ id: LIVE })
          yield* core.RefreshDataSource({ id: LIVE })
        }).pipe(Effect.scoped, Effect.provide(app()))
        yield* Effect.gen(function* () {
          const { call } = yield* setup
          const since = new Date(now - 60_000).toISOString()
          const said = yield* call("slack_read_channel", { target: "#incidents", since })
          assert.include(said, "It is slow again.")
          assert.notInclude(said, "The disk is slow.")
        }).pipe(Effect.scoped, Effect.provide(app()))
      }).pipe(Effect.scoped),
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
    "is a thread I open by its link, and nothing a text links to",
    () => {
      const [asked, linked, reply] = [90, 80, 70].map((minutes) =>
        tsOf(Date.now() - minutes * 60_000),
      ) as [string, string, string]
      const linkOf = (channel: string, ts: string, thread?: string) =>
        `https://acme.slack.com/archives/${channel}/p${ts.replace(".", "")}${thread === undefined ? "" : `?thread_ts=${thread}&cid=${channel}`}`
      const wrote = (ts: string, text: string, thread: string | null = null): FakeMessage => ({
        channel: "C0BACKEND",
        ts,
        user: "U0LEO",
        text,
        thread,
      })
      const body = ({ call, core, slack, target }: Effect.Success<typeof setup>) =>
        Effect.gen(function* () {
          const id = `C0BACKEND:${asked}`
          const other = `C0BACKEND:${linked}`
          const refusedTo = (thread: string) =>
            Effect.map(call("slack_read_thread", { thread }), (said) => {
              assert.include(said, "This thread cannot be read", thread)
              assert.notInclude(said, "quokka", thread)
            })
          yield* refusedTo(id)
          assert.strictEqual((yield* target(id))?._tag, "Gone")
          // Its page opens nothing either.
          const closed = yield* until(slack.WatchThread({ id }), () => true)
          assert.deepInclude(closed, { open: false, messages: [], readAt: null })

          for (const [link, why] of [
            ["not a link", "slack.open.notALink"],
            [linkOf("D0ANA", asked), "slack.open.direct"],
            [linkOf("C0BACKEND", asked).replace("acme", "globex"), "slack.open.otherSpace"],
            [linkOf("C0RANDOM", asked), "slack.thread.unseen"],
            [linkOf("C0BACKEND", tsOf(0)), "slack.thread.unseen"],
          ] as const) {
            const refused = yield* Effect.flip(slack.OpenThread({ link }))
            assert.strictEqual(
              refused._tag === "Refused" ? keyOf(refused.message) : null,
              why,
              link,
            )
          }
          yield* refusedTo(id)

          // By the link of one of its replies.
          assert.strictEqual(
            yield* slack.OpenThread({ link: linkOf("C0BACKEND", reply, asked) }),
            id,
          )
          const view = yield* until(
            slack.WatchThread({ id }),
            (one) => one.open && one.people.U0LEO !== undefined,
          )
          assert.deepInclude(view, { state: "quiet", leftOut: 0, problem: null })
          assert.lengthOf(view.messages, 2)
          assert.include(yield* call("slack_read_thread", { thread: id }), "The word is quokka.")
          // What it links to is as closed as before.
          yield* refusedTo(other)
          yield* refusedTo(linkOf("C0BACKEND", linked))
          assert.strictEqual((yield* target(other))?._tag, "Gone")

          const found = yield* target(id)
          if (found?._tag !== "Found") return assert.fail("not a target")
          const { snapshot } = found
          assert.deepInclude(snapshot, {
            url: linkOf("C0BACKEND", asked),
            href: `/p/slack/thread/${id}`,
            stages: ["quiet"],
          })
          assert.deepInclude(snapshot.values, { channel: "backend", state: "quiet", replies: 1 })
          assert.notInclude(JSON.stringify(snapshot), "quokka")
          assert.strictEqual(snapshot.workspace._tag, "Pick")
          const parsed = (text: string) =>
            Effect.map(core.ListParsedTargets({ text }), (all) => all.map(({ ref }) => ref.id))
          assert.deepStrictEqual(yield* parsed(linkOf("C0BACKEND", reply, asked)), [id])
          assert.deepStrictEqual(yield* parsed(linkOf("C0BACKEND", linked)), [])
          const links = yield* core.ListLinks({ target: snapshot.ref })
          assert.deepStrictEqual(links, [])
        })
      return inSandbox(body, {}, [
        wrote(asked, `The word is quokka. See <${linkOf("C0BACKEND", linked)}|this>`),
        wrote(reply, "Noted.", asked),
        wrote(linked, "Another quokka."),
      ])
    },
    60_000,
  )

  it.live(
    "keeps a thread I opened once Daive starts again, until it is old or gone from my sight",
    () => {
      const DAY = 24 * 60 * 60_000
      const now = Date.now()
      const [recent, old] = [tsOf(now - DAY), tsOf(now - 20 * DAY)]
      const ids = {
        kept: `C0BACKEND:${recent}`,
        old: `C0BACKEND:${old}`,
        unseen: `C0RANDOM:${recent}`,
        elsewhere: `C0BACKEND:${tsOf(now - 2 * DAY)}`,
      }
      const wrote = (channel: string, ts: string, text: string): FakeMessage => ({
        channel,
        ts,
        user: "U0LEO",
        text,
        thread: null,
      })
      const threads = [
        { id: ids.kept, space: "T0ACME", at: now - DAY },
        { id: ids.old, space: "T0ACME", at: now - 19 * DAY },
        { id: ids.unseen, space: "T0ACME", at: now - DAY },
        { id: ids.elsewhere, space: "T0OTHER", at: now - DAY },
      ]
      return inSandbox(
        ({ call, home }) =>
          Effect.gen(function* () {
            const kept = yield* filesOf(home).pipe(
              Effect.map((all) => all.find((one) => one.path === "data/slack/opened.json")?.text),
              Effect.delay("50 millis"),
              Effect.repeat({ until: (text) => text !== undefined && !text.includes(old) }),
              Effect.timeout("20 seconds"),
            )
            assert.include(kept, ids.kept)
            for (const id of [ids.old, ids.unseen, ids.elsewhere]) assert.notInclude(kept, id)
            assert.include(yield* call("slack_read_thread", { thread: ids.kept }), "Still here.")
            for (const thread of [ids.old, ids.unseen]) {
              const said = yield* call("slack_read_thread", { thread })
              assert.include(said, "This thread cannot be read")
              assert.notInclude(said, "quokka")
            }
          }),
        {},
        [
          wrote("C0BACKEND", old, "An old quokka."),
          wrote("C0BACKEND", recent, "Still here."),
          wrote("C0RANDOM", recent, "A quokka elsewhere."),
        ],
        threads,
      )
    },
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
            assert.deepStrictEqual(snapshot.values, { read_to: "2025-12-23T09:58:00.000Z" })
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
