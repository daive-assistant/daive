import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  dataSourceId,
  NO_CHOICES,
  plan,
  type Run,
  type SessionEntry,
  type SpaceView,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { SlackPlugin, THREAD_KIND } from "../src/shared/index.ts"
import { follow, temporaryHome, watchOf } from "./home.ts"

// The real app, two plugins and their fakes: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** This plugin beside Linear and GitLab. */
const TEAM = fileURLToPath(new URL("./fixtures/team", import.meta.url))

const ofThread = (view: SpaceView) =>
  view.targets.find((one) => one.target.ref.kind === THREAD_KIND)

describe("a thread of Slack", () => {
  it.live("has GitLab read and follow nothing on the word of who writes in it", () =>
    Effect.gen(function* () {
      const home = yield* temporaryHome
      yield* follow(home, watchOf("C0INCIDENTS"))
      yield* Effect.gen(function* () {
        const core = yield* coreClient
        const slack = yield* pluginClient(SlackPlugin)
        const sandbox = yield* sandboxClient
        yield* until(core.WatchDataSources(), (all) =>
          all.some(
            (one) => one.id === dataSourceId("gitlab", "synced", "all") && one.readAt !== null,
          ),
        )
        // One GitLab's sync holds, and one it does not: it is not mine.
        const [mine] = yield* core
          .ListParsedTargets({ text: "team/api!42" })
          .pipe(Effect.repeat({ until: (all) => all.length > 0 }), Effect.timeout("20 seconds"))
        const url = mine?.url
        if (mine === undefined || !url) return assert.fail("no merge request")
        const opened = Effect.map(
          until(core.WatchDataSources(), () => true),
          (all) => all.map((one) => one.id).filter((id) => id.startsWith("gitlab.opened")),
        )
        assert.deepStrictEqual(yield* opened, [])
        yield* until(slack.WatchSlack(), (one) => one.who !== null)
        yield* sandbox.Happen({
          cue: "slack/message",
          args: {
            channel: "C0INCIDENTS",
            from: "U0ANA",
            text: `<${url.replace("/42", "/50")}> goes with <${url}>.`,
          },
        })
        const links = yield* core.ListLinks({ target: mine.ref }).pipe(
          Effect.repeat({
            until: (all) => all.some(({ link }) => link.relation === "slack.names"),
          }),
          Effect.timeout("20 seconds"),
        )
        const named = links.find(({ link }) => link.relation === "slack.names")
        assert.strictEqual(named?.link.certainty, "guessed")
        const thread = named?.other.ref ?? mine.ref
        assert.strictEqual(thread.kind, THREAD_KIND)
        const all = yield* core.ListLinks({ target: thread })
        assert.lengthOf(
          all.filter(({ link }) => link.relation === "slack.names"),
          1,
        )
        assert.deepStrictEqual(yield* opened, [])
      }).pipe(Effect.scoped, Effect.provide(SandboxTestApp({ project: TEAM, home, seed: "ready" })))
    }).pipe(Effect.scoped),
  )

  it.live("shows in the space of the issue it names, as a guess, and is worked on", () =>
    Effect.gen(function* () {
      const home = yield* temporaryHome
      yield* follow(home, watchOf("C0INCIDENTS", { workspace: "gone" }))
      yield* Effect.gen(function* () {
        const core = yield* coreClient
        const slack = yield* pluginClient(SlackPlugin)
        const sandbox = yield* sandboxClient
        const [issue] = yield* core
          .ListParsedTargets({ text: "ENG-31" })
          .pipe(Effect.repeat({ until: (all) => all.length > 0 }), Effect.timeout("20 seconds"))
        if (issue === undefined) return assert.fail("no issue")
        yield* until(slack.WatchSlack(), (one) => one.who !== null)
        const { space } = yield* core.CreateSpace({
          draft: {
            name: "Exports",
            note: "",
            follows: [{ _tag: "Target", ref: issue.ref, label: issue.label }],
          },
          alone: [],
          message: "",
          from: null,
        })
        // A colleague writes, in a channel I follow, a message for nobody.
        yield* sandbox.Happen({
          cue: "slack/message",
          args: {
            channel: "C0INCIDENTS",
            from: "U0ANA",
            text: "Same as <https://linear.app/acme/issue/ENG-31|the export>, zanzibar.",
          },
        })
        const view = yield* until(
          core.WatchSpace({ id: space.id }),
          (one) => ofThread(one) !== undefined,
        )
        const thread = ofThread(view)
        if (thread === undefined) return assert.fail("no thread")
        assert.isFalse(thread.followed)
        assert.deepStrictEqual(
          thread.linkedTo.map((one) => one.certainty),
          ["guessed"],
        )
        assert.strictEqual(thread.target.title, "Ana Diaz · #incidents")

        // `Work on this`: a session told which thread to read, and no word of it in the run.
        const catalog = yield* until(core.WatchCatalog(), (one) => one.launchables.length > 0)
        const launchable = catalog.launchables.find(
          ({ subject }) => subject.kind === "session" && subject.name === "new",
        )
        if (launchable === undefined) return assert.fail("no action")
        const [found] = yield* until(
          core.WatchTargets({ refs: [thread.target.ref] }),
          (all: ReadonlyArray<TargetLookup>) => all[0]?._tag === "Found",
        )
        if (found?._tag !== "Found") return assert.fail("no target")
        const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
        const planned = plan({
          launchable,
          targets: [found.snapshot],
          kinds: catalog.targetKinds,
          workspaces,
          reads: {},
          choices: { ...NO_CHOICES, workspace: workspaces[0]?.id ?? null },
        })
        if (planned.request === null) return assert.fail(JSON.stringify(planned.needs))
        const { run } = yield* core.Launch({ request: planned.request })
        const started = yield* until(core.WatchRun({ id: run.id }), (one: Run) =>
          Boolean(one.sessions[0]),
        )
        assert.notInclude(JSON.stringify(started), "zanzibar")
        const first = yield* until(
          core.WatchSession({ id: started.sessions[0] ?? "" }),
          ({ event }: SessionEntry) => event._tag === "UserMessage",
        )
        const said = JSON.stringify(first)
        assert.include(said, thread.target.ref.id)
        assert.include(said, "slack_read_thread")
        yield* Stream.runDrain(
          core
            .WatchSession({ id: started.sessions[0] ?? "" })
            .pipe(Stream.takeUntil(({ event }) => event._tag === "TurnFinished")),
        ).pipe(Effect.timeout("20 seconds"))
      }).pipe(Effect.scoped, Effect.provide(SandboxTestApp({ project: TEAM, home, seed: "ready" })))
    }).pipe(Effect.scoped),
  )
})
