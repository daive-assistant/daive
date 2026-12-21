import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, serveFake, TestApp, until } from "@daive/sandbox/testing"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path, Redacted } from "effect"
import linear from "../src/sandbox/index.ts"
import { FAKE_KEY, FakeLinear, initialWorld, WORLD_KEY } from "../src/sandbox/world.ts"
import { LinearPlugin, type LinearState } from "../src/shared/index.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const fakeLinear = Effect.gen(function* () {
  const fake = yield* serveFake(linear)
  yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
  return fake
})

/** The plugin pointed at the fake, its key in the vault (in memory: set again on each start). */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "linear", values: { url: `${url}/graphql` } })
    yield* core.SetPluginSecret({
      plugin: "linear",
      name: "apiKey",
      value: Redacted.make(FAKE_KEY),
    })
  })

const readyOf = (state: LinearState) => (state._tag === "Ready" ? state : null)

/** The plugin's state once the copy is whole. */
const copied = Effect.gen(function* () {
  const plugin = yield* pluginClient(LinearPlugin)
  return yield* until(plugin.WatchLinear(), (state) => {
    const ready = readyOf(state)
    return ready !== null && ready.sync.phase === "live" && ready.sync.copied === 60
  })
})

/** A home kept across the two apps of a test: a restart. */
const home = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "daive-linear-views-" })),
  Effect.provide(NodeServices.layer),
  Effect.orDie,
)

const keysOf = (page: {
  readonly items: ReadonlyArray<{ readonly issue: { readonly key: string } }>
}) => page.items.map((one) => one.issue.key).toSorted()

describe("my views of the issues", () => {
  it.live(
    "are files of authored/linear/views/, back after a restart; a word finds by the title",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeLinear
        const folder = yield* home
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const views = path.join(folder, "authored", "linear", "views")

        yield* Effect.gen(function* () {
          yield* connect(fake.url)
          yield* copied
          const plugin = yield* pluginClient(LinearPlugin)

          // A word alone looks in the title and the key.
          const vat = yield* until(plugin.WatchIssues({ view: "all", filter: "vat" }), () => true)
          assert.deepStrictEqual(keysOf(vat), ["ENG-7"])
          const refused = yield* until(
            plugin.WatchIssues({ view: "all", filter: "team:ENG AND (" }),
            () => true,
          ).pipe(Effect.flip)
          assert.strictEqual(refused._tag, "Refused")

          // `v`: a view, a file of the project, its id from its name.
          const made = yield* plugin.SaveIssueView({
            id: null,
            name: "This cycle",
            filter: "team:ENG AND cycle:current AND NOT blocked",
          })
          assert.strictEqual(made.id, "thisCycle")
          const file = JSON.parse(yield* fs.readFileString(path.join(views, "thisCycle.json")))
          assert.deepStrictEqual(file, {
            version: 1,
            name: "This cycle",
            filter: "team:ENG AND cycle:current AND NOT blocked",
          })
          const cycle = yield* until(
            plugin.WatchIssues({ view: "thisCycle", filter: "" }),
            (page) => page.total > 0,
          )
          assert.isTrue(
            cycle.items.every((one) => one.issue.team.key === "ENG" && one.issue.cycle?.current),
          )
          assert.notInclude(keysOf(cycle), "ENG-41")

          // A view that follows a view of Linear lists what Linear says it holds.
          yield* plugin.SaveIssueView({
            id: null,
            name: "API bugs",
            filter: "linear_view:view-api-bugs",
          })
          const followed = yield* until(
            plugin.WatchIssues({ view: "apiBugs", filter: "" }),
            (page) => page.total === 3,
          )
          assert.deepStrictEqual(keysOf(followed), ["ENG-12", "ENG-33", "ENG-7"])

          // A file of the folder that cannot be read is named, and left as it is.
          yield* fs.writeFileString(path.join(views, "broken.json"), "{ not json")
          const named = yield* until(
            plugin.WatchLinear(),
            (state) => (readyOf(state)?.unreadableViews.length ?? 0) > 0,
          )
          assert.deepStrictEqual(
            readyOf(named)?.unreadableViews.map((one) => one.file),
            ["views/broken.json"],
          )
          assert.deepStrictEqual(
            readyOf(named)?.views.map((one) => one.id),
            ["apiBugs", "thisCycle"],
          )
        }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

        // Started again: the views are the files, and the broken one was never rewritten.
        yield* Effect.gen(function* () {
          yield* connect(fake.url)
          const plugin = yield* pluginClient(LinearPlugin)
          const state = yield* until(
            plugin.WatchLinear(),
            (state) => (readyOf(state)?.views.length ?? 0) === 2,
          )
          assert.deepStrictEqual(
            readyOf(state)?.views.map((one) => one.name),
            ["API bugs", "This cycle"],
          )
          const again = yield* until(
            plugin.WatchIssues({ view: "thisCycle", filter: "vat" }),
            (page) => page.total > 0,
          )
          assert.deepStrictEqual(keysOf(again), ["ENG-7"])
          yield* plugin.RemoveIssueView({ id: "apiBugs" })
          assert.isFalse(yield* fs.exists(path.join(views, "apiBugs.json")))
        }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

        assert.strictEqual(yield* fs.readFileString(path.join(views, "broken.json")), "{ not json")
      }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("a folder rule that cannot be read is named on the page, and left as it is", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      const folder = yield* home
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const rules = path.join(folder, "authored", "linear", "folders")
      yield* Effect.gen(function* () {
        yield* connect(fake.url)
        yield* copied
        const plugin = yield* pluginClient(LinearPlugin)
        // A rule that works, one a conflict broke, and one whose repository is no repository.
        yield* plugin.SaveFolderRule({ filter: "team:ENG", repository: "git.example.com/acme/app" })
        yield* fs.writeFileString(path.join(rules, "broken.json"), "<<<<<<< HEAD\n{")
        const wrong = JSON.stringify({ version: 1, filter: "team:WEB", repository: "acme web" })
        yield* fs.writeFileString(path.join(rules, "wrong.json"), wrong)
        const named = yield* until(
          plugin.WatchLinear(),
          (state) => (readyOf(state)?.unreadableFolders.length ?? 0) === 2,
        )
        assert.deepStrictEqual(
          readyOf(named)?.unreadableFolders.map((one) => one.file),
          ["folders/broken.json", "folders/wrong.json"],
        )
        assert.strictEqual(
          yield* fs.readFileString(path.join(rules, "broken.json")),
          "<<<<<<< HEAD\n{",
        )
        assert.strictEqual(yield* fs.readFileString(path.join(rules, "wrong.json")), wrong)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
