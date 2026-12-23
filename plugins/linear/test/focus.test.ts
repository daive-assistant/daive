import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  saveSecret,
  serveFake,
  TestApp,
  until,
} from "@daive/sandbox/testing"
import { dataSourceId, type SpaceView } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, SubscriptionRef } from "effect"
import linear from "../src/sandbox/index.ts"
import { FAKE_KEY, FakeLinear, initialWorld, WORLD_KEY } from "../src/sandbox/world.ts"
import { LinearPlugin } from "../src/shared/index.ts"

// The real app, its sandbox and its seed: slower than the default under load.
vi.setConfig({ testTimeout: 40_000 })

/** The team's project, where Linear and GitLab live side by side. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const titled = (view: SpaceView, title: string) =>
  view.targets.find((one) => one.target.title === title)

describe("a space on a project of Linear", () => {
  it.live("holds its issues, and my colleagues' merge requests linked to them", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const sandbox = yield* sandboxClient
      const names = ["Write the exports page by page", "Share the CSV writer"]
      const view = yield* until(core.WatchSpace({ id: "exports" }), (one) =>
        ["Export as CSV", "Paginate exports", ...names].every((name) => titled(one, name)),
      )
      const csv = titled(view, "Export as CSV")
      assert.isTrue(csv?.followed)
      for (const name of names) {
        const change = titled(view, name)
        assert.strictEqual(change?.target.ref.kind, "gitlab.merge_request")
        assert.isFalse(change?.followed)
        assert.notStrictEqual(change?.target.who, undefined)
        assert.strictEqual(change?.linkedTo.length, 1)
      }
      // The rest of the repository is another subject.
      assert.isTrue(view.targets.every((one) => one.followed || one.linkedTo.length > 0))

      // One more, as I look: it comes by itself, and the live list tells it.
      yield* sandbox.Happen({
        cue: "gitlab/opened",
        args: { title: "Quote the CSV cells", author: "alice", branch: "fix/eng-31-quotes" },
      })
      const after = yield* until(
        core.WatchSpace({ id: "exports" }),
        (one) => titled(one, "Quote the CSV cells") !== undefined,
      )
      assert.strictEqual(after.targets.length, view.targets.length + 1)
    }).pipe(
      Effect.provide(SandboxTestApp({ project: TEAM, seed: "focus" })),
      Effect.scoped,
      Effect.provide(NodeServices.layer),
    ),
  )
})

describe("a space on a view", () => {
  const labelsOf = (view: { readonly targets: SpaceView["targets"] }) =>
    view.targets
      .filter((one) => one.followed)
      .map((one) => one.target.label)
      .toSorted()

  /** The plugin on its fake, its copy whole. */
  const connected = Effect.gen(function* () {
    const fake = yield* serveFake(linear)
    const world = yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
    const core = yield* coreClient
    const plugin = yield* pluginClient(LinearPlugin)
    yield* core.SetPluginSettings({
      plugin: "linear",
      values: { url: `${fake.url}/graphql` },
    })
    yield* saveSecret({ owner: "linear", name: "apiKey", value: FAKE_KEY })
    yield* until(
      plugin.WatchLinear(),
      (state) => state._tag === "Ready" && state.sync.phase === "live" && state.sync.copied === 60,
    )
    return { core, plugin, world }
  })

  it.live("of mine holds what its filter lists, again when I change the filter", () =>
    Effect.gen(function* () {
      const { core, plugin } = yield* connected
      const save = (filter: string, name = "Exports") =>
        plugin.SaveIssueView({ id: name === "Exports" ? null : "exports", name, filter })
      yield* save("project:Exports")
      const { space } = yield* core.CreateSpace({
        draft: {
          name: "Exports",
          note: "",
          follows: [{ _tag: "View", kind: "linear.issue", view: "exports", label: "Exports" }],
        },
        alone: [],
        message: "",
        from: null,
      })
      const before = yield* until(core.WatchSpace({ id: space.id }), (one) => one.total > 0)
      assert.deepStrictEqual(labelsOf(before), ["ENG-31", "ENG-35"])

      // No issue moved: the filter did, and the view another name.
      yield* save("key:ENG-7 OR key:ENG-12", "The late ones")
      const after = yield* until(
        core.WatchSpace({ id: space.id }),
        (one) => one.total > 0 && !labelsOf(one).includes("ENG-31"),
      )
      assert.deepStrictEqual(labelsOf(after), ["ENG-12", "ENG-7"])
      assert.isFalse(after.follows[0]?.gone)

      yield* plugin.RemoveIssueView({ id: "exports" })
      const gone = yield* until(core.WatchSpace({ id: space.id }), (one) => one.total === 0)
      assert.isTrue(gone.follows[0]?.gone)
    }).pipe(
      Effect.provide(TestApp({ plugins: [PLUGIN] })),
      Effect.scoped,
      Effect.provide(NodeServices.layer),
    ),
  )

  it.live(
    "saved in Linear holds the issues of the copy that Linear lists, read for a preview",
    () =>
      Effect.gen(function* () {
        const { core, world } = yield* connected
        const catalog = yield* until(core.WatchCatalog(), (one) =>
          one.targetKinds.some(
            ({ kind, groups }) =>
              kind === "linear.issue" && groups?.items.some((group) => group.as !== undefined),
          ),
        )
        const groups = catalog.targetKinds.find((one) => one.kind === "linear.issue")?.groups?.items
        const view = groups?.find((group) => group.label === "API bugs")
        assert.strictEqual(view?.id, "view:view-api-bugs")
        assert.isDefined(view?.note)
        const follows = [
          {
            _tag: "Group" as const,
            kind: "linear.issue",
            group: view?.id ?? "",
            label: "API bugs",
            only: "all" as const,
          },
        ]
        const preview = yield* until(core.WatchSpacePreview({ follows }), (one) => one.total === 3)
        assert.deepStrictEqual(labelsOf(preview), ["ENG-12", "ENG-33", "ENG-7"])

        const { space } = yield* core.CreateSpace({
          draft: { name: "Bugs", note: "", follows },
          alone: [],
          message: "",
          from: null,
        })
        yield* until(core.WatchSpace({ id: space.id }), (one) => one.total === 3)
        // Someone takes its label off in Linear: the view no longer lists it, and it leaves.
        yield* SubscriptionRef.update(world, (now) => ({
          ...now,
          issues: now.issues.map((issue) =>
            issue.id === "issue-eng-33"
              ? { ...issue, labels: [], updatedAt: new Date(Date.now() + 1_000).toISOString() }
              : issue,
          ),
        }))
        const readAgain = Effect.gen(function* () {
          yield* core.RefreshDataSource({ id: dataSourceId("linear", "synced", "all") })
          yield* core.RefreshDataSource({ id: dataSourceId("linear", "view", "view-api-bugs") })
          yield* Effect.sleep("300 millis")
        })
        const left = yield* until(core.WatchSpace({ id: space.id }), (one) => one.total === 2).pipe(
          Effect.raceFirst(Effect.forever(readAgain)),
        )
        assert.deepStrictEqual(labelsOf(left), ["ENG-12", "ENG-7"])
      }).pipe(
        Effect.provide(TestApp({ plugins: [PLUGIN] })),
        Effect.scoped,
        Effect.provide(NodeServices.layer),
      ),
  )
})
