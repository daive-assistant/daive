import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  saveSecret,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { limitHit, limitNear } from "../src/sandbox/cues.ts"
import type { FakeWorld } from "../src/sandbox/state.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import type { GitHubState } from "../src/shared/index.ts"
import { GitHubPlugin } from "../src/shared/plugin.ts"
import { referenceOf } from "../src/shared/reference.ts"
import { fakeGitHub } from "./fixtures.ts"

/** The plugin in the real app, on its own calls, against the fake GitHub. */

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const referencesOf = (state: GitHubState, view: string) =>
  state._tag === "Ready"
    ? (state.views.find((one) => one.view.id === view)?.items ?? []).map((one) =>
        referenceOf(one.pullRequest),
      )
    : []

/** The app connected to a fake whose world is changed by `change` first, once both lists are read. */
const connected = (
  options: {
    readonly allowWrites?: boolean
    readonly change?: (world: FakeWorld) => FakeWorld
    readonly values?: Readonly<Record<string, ReadonlyArray<string>>>
  } = {},
) =>
  Effect.gen(function* () {
    const fake = yield* fakeGitHub
    yield* fake.change(options.change ?? ((world) => world))
    const core = yield* coreClient
    yield* core.SetPluginSettings({
      plugin: "github",
      values: { url: fake.url, allowWrites: options.allowWrites === true, ...options.values },
    })
    yield* saveSecret({ owner: "github", name: "token", value: FAKE_TOKEN })
    const github = yield* pluginClient(GitHubPlugin)
    const state = yield* until(
      github.WatchPullRequestViews(),
      (one) => referencesOf(one, "mine").length > 0,
    )
    yield* until(github.WatchIssues(), (one) => one._tag === "Ready" && one.items.length > 0)
    return { fake, core, github, state }
  })

const app = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  test.pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped)

describe("the copy", () => {
  it.live("holds mine, and those to review, a team's among them", () =>
    app(
      Effect.gen(function* () {
        const { state } = yield* connected()
        assert.sameMembers(referencesOf(state, "mine"), [
          "acme/web#12",
          ...[42, 36, 37, 38, 39, 40].map((number) => `acme/api#${number}`),
        ])
        assert.sameMembers(referencesOf(state, "toReview"), [
          "acme/api#43",
          "acme/api#45",
          "acme/api#35",
          "acme/web#9",
        ])
      }),
    ),
  )

  it.live("takes a pull request a setting names, someone else's, in no fixed view", () =>
    app(
      Effect.gen(function* () {
        const { state } = yield* connected({ values: { syncQueries: ["repo:acme/api"] } })
        assert.isTrue(
          state._tag === "Ready" && state.synced.some((one) => one.pullRequest.number === 50),
        )
        assert.notInclude(referencesOf(state, "mine"), "acme/api#50")
      }),
    ),
  )

  it.live(
    "keeps the rest when an organization refuses the token, and says how many it misses",
    () =>
      app(
        Effect.gen(function* () {
          const { state } = yield* connected({
            change: (world) => ({
              ...world,
              repositories: world.repositories.map((one) =>
                one.name === "acme/web" ? { ...one, refused: true } : one,
              ),
            }),
          })
          assert.lengthOf(referencesOf(state, "mine"), 6)
          assert.isAbove(state._tag === "Ready" ? state.refused : 0, 0)
        }),
      ),
  )

  it.live(
    "reads the checks another way with a token that reads none, and says they are partial",
    () =>
      app(
        Effect.gen(function* () {
          const { github } = yield* connected({
            change: (world) => ({ ...world, fineGrained: true }),
          })
          const read = yield* github.ListPullRequest({ repository: "acme/api", number: 39 })
          assert.isTrue(read.checks.partial)
          assert.deepStrictEqual(
            read.checks.checks.filter((one) => one.status === "failed").map((one) => one.name),
            ["e2e"],
          )
          assert.include(read.blocks, "checksFailed")
        }),
      ),
  )

  it.live("reads the issues of a server that lacks their newer fields", () =>
    app(
      Effect.gen(function* () {
        const { github } = yield* connected({ change: (world) => ({ ...world, older: true }) })
        const { issue } = yield* github.ListIssue({ repository: "acme/api", number: 44 })
        assert.strictEqual(issue.title, "Exporting the orders of a year times out")
        assert.isNull(issue.type)
        assert.isNull(issue.parent)
      }),
    ),
  )
})

describe("a space on a view of mine", () => {
  it.live("holds what its filter lists, again when I change the filter", () =>
    app(
      Effect.gen(function* () {
        const { core, github } = yield* connected()
        const save = (id: string | null, filter: string) =>
          github.SavePullRequestView({ id, name: "Web", filter })
        const { id } = yield* save(null, "repo:acme/web")
        const { space } = yield* core.CreateSpace({
          draft: {
            name: "Web",
            note: "",
            follows: [{ _tag: "View", kind: "github.pull_request", view: id, label: "Web" }],
          },
          alone: [],
          message: "",
          from: null,
        })
        const held = (all: ReadonlyArray<string>) =>
          until(
            core.WatchSpace({ id: space.id }),
            (one) =>
              one.targets
                .map(({ target }) => target.label)
                .toSorted()
                .join() === [...all].toSorted().join(),
          )
        yield* held(["acme/web#12", "acme/web#9"])
        // No pull request moved: the filter did.
        yield* save(id, "repo:acme/web AND author:me")
        const after = yield* held(["acme/web#12"])
        assert.isFalse(after.follows[0]?.gone)
      }),
    ),
  )
})

describe("the hourly limit", () => {
  it.live("holds the copy when it is near, and reads what I ask; nothing once it is spent", () =>
    app(
      Effect.gen(function* () {
        const { fake, github } = yield* connected()
        yield* fake.change(limitNear)
        // An answer says it: the page shows it, and the copy waits.
        const ask = github.ListPullRequest({ repository: "acme/api", number: 42, fresh: true })
        yield* ask
        const near = yield* until(
          github.WatchPullRequestViews(),
          (one) => one._tag === "Ready" && one.limit !== null,
        )
        assert.isFalse(near._tag === "Ready" && near.limit?.spent)
        yield* ask

        yield* fake.change(limitHit)
        // The answer that says there is nothing left, then nothing leaves.
        yield* Effect.exit(ask)
        const count = fake.requests.length
        const failed = yield* Effect.flip(ask)
        assert.strictEqual(
          failed._tag === "RemoteFailed" && textKeyOf(failed.message),
          "core.connections.read.limited",
        )
        assert.strictEqual(fake.requests.length, count)
        // What was copied stays.
        assert.isAbove(
          referencesOf(yield* until(github.WatchPullRequestViews(), () => true), "mine").length,
          0,
        )
      }),
    ),
  )
})

describe("my gestures on an issue", () => {
  it.live("are refused while writes are off, and never close a pull request", () =>
    app(
      Effect.gen(function* () {
        const { fake, core, github } = yield* connected()
        const refusalOf = (id: string) =>
          Effect.map(Effect.flip(github.SetIssueState({ id, to: "completed" })), (error) =>
            error._tag === "Refused" ? textKeyOf(error.message) : error._tag,
          )
        assert.strictEqual(yield* refusalOf("I_acme-api_47"), "github.write.off")
        yield* core.SetPluginSettings({
          plugin: "github",
          values: { url: fake.url, allowWrites: true },
        })
        assert.strictEqual(yield* refusalOf("PR_acme-api_42"), "github.issue.notAnIssue")
        assert.deepStrictEqual(fake.writes, [])
      }),
    ),
  )

  it.live("close it with a reason, open it again, and comment as I typed", () =>
    app(
      Effect.gen(function* () {
        const { fake, github } = yield* connected({ allowWrites: true })
        const id = "I_acme-api_47"
        const listed = (test: boolean) =>
          until(
            github.WatchIssues(),
            (one) =>
              one._tag === "Ready" && one.items.some(({ issue }) => issue.id === id) === test,
          )
        const closed = yield* github.SetIssueState({ id, to: "not_planned" })
        assert.deepInclude(closed.issue, { state: "closed", reason: "not_planned" })
        yield* listed(false)
        // Done already: nothing is sent again.
        yield* github.SetIssueState({ id, to: "not_planned" })
        assert.lengthOf(fake.writes, 1)
        const open = yield* github.SetIssueState({ id, to: "open" })
        assert.strictEqual(open.issue.state, "open")
        yield* listed(true)
        const text = "Thanks @alice, fixes #41"
        const said = yield* github.AddIssueComment({ id, text })
        assert.strictEqual(said.comments?.at(-1)?.body, text)
        assert.deepStrictEqual(
          fake.writes.map((one) => one.body),
          [
            { state: "closed", state_reason: "not_planned" },
            { state: "open", state_reason: "reopened" },
            { body: text },
          ],
        )
        const empty = yield* Effect.flip(github.AddIssueComment({ id, text: "  " }))
        assert.strictEqual(
          empty._tag === "Refused" && textKeyOf(empty.message),
          "github.comment.empty",
        )
      }),
    ),
  )
})

describe("a reference", () => {
  it.live("opens a pull request or an issue, whichever it is, and says when there is none", () =>
    app(
      Effect.gen(function* () {
        const { github } = yield* connected()
        const kindOf = (number: number) =>
          Effect.map(github.ListReference({ repository: "acme/api", number }), (one) => one.kind)
        assert.strictEqual(yield* kindOf(42), "pull_request")
        assert.strictEqual(yield* kindOf(41), "issue")
        // One the copy does not hold: read, then followed.
        const other = yield* github.ListPullRequest({ repository: "acme/api", number: 50 })
        assert.strictEqual(other.pullRequest.author, "bob")
        const none = yield* Effect.flip(
          github.ListPullRequest({ repository: "acme/api", number: 999 }),
        )
        assert.strictEqual(none._tag === "RemoteFailed" && none.reason, "missing")
        const commits = yield* github.ListPullRequestCommits({ repository: "acme/api", number: 42 })
        assert.deepStrictEqual(
          commits.commits.map((one) => one.title)[0],
          "Redirect to next once signed in",
        )
      }),
    ),
  )
})
