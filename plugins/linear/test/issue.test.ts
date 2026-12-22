import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  serveFake,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { Refused } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Redacted, SubscriptionRef } from "effect"
import linear from "../src/sandbox/index.ts"
import { down, FAKE_KEY, FakeLinear, initialWorld, up, WORLD_KEY } from "../src/sandbox/world.ts"
import { LinearPlugin, type LinearState } from "../src/shared/index.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const fakeLinear = Effect.gen(function* () {
  const fake = yield* serveFake(linear)
  const world = yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
  return { ...fake, world }
})

/** The plugin pointed at the fake, its key in the vault. */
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

/** What a refusal says; nothing for another failure. */
const messageOf = (error: { readonly _tag: string }) =>
  error instanceof Refused ? error.message : { literal: error._tag }

const readyOf = (state: LinearState) => (state._tag === "Ready" ? state : null)

/** Once the copy is whole. */
const copied = Effect.gen(function* () {
  const plugin = yield* pluginClient(LinearPlugin)
  return yield* until(plugin.WatchLinear(), (state) => {
    const ready = readyOf(state)
    return ready !== null && ready.sync.phase === "live" && ready.sync.copied === 60
  })
})

describe("the page of an issue", () => {
  it.live("says a key Linear does not have is not found", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      const missing = yield* until(plugin.WatchIssue({ key: "ENG-999" }), () => true).pipe(
        Effect.flip,
      )
      assert.strictEqual(missing._tag, "Refused")
      assert.strictEqual(textKeyOf(messageOf(missing)), "linear.issue.notFound")
      // A team Linear does not have: nothing is asked, the same answer.
      const unknown = yield* until(plugin.WatchIssue({ key: "UTF-8" }), () => true).pipe(
        Effect.flip,
      )
      assert.strictEqual(textKeyOf(messageOf(unknown)), "linear.issue.notFound")
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("shows the copy's issue, its sub-issues and its comments", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      const page = yield* until(
        plugin.WatchIssue({ key: "ENG-31" }),
        (detail) => detail.comments !== null,
      )
      assert.strictEqual(page.item.issue.title, "Export as CSV")
      assert.strictEqual(page.commentsFailed, null)
      assert.deepStrictEqual(
        page.comments?.map((one) => one.author),
        ["Bob Martin", "Ana Pérez"],
      )
      // Its sub-issues: ENG's from the copy, OPS's (a team it does not copy) by its key alone.
      assert.deepStrictEqual(
        page.subIssues.map((one) => [one.key, one.copied, one.title !== null]),
        [
          ["ENG-42", true, true],
          ["ENG-43", true, true],
          ["ENG-45", true, true],
          ["OPS-3", false, false],
        ],
      )
      // An issue outside the copy opens too: read from Linear, then kept read.
      const outside = yield* until(
        plugin.WatchIssue({ key: "OPS-3" }),
        (detail) => detail.comments !== null,
      )
      assert.strictEqual(outside.item.issue.title, "Serve the exports from a bucket")
      assert.strictEqual(outside.item.issue.parent?.key, "ENG-31")
      // What a team offers its issues.
      const values = yield* plugin.ListTeamValues({ team: "ENG" })
      assert.deepStrictEqual(
        values.states.map((one) => one.name),
        ["Triage", "Backlog", "Todo", "In Progress", "In Review", "Done", "Canceled", "Duplicate"],
      )
      assert.include(
        values.members.map((one) => one.handle),
        "ada",
      )
      assert.deepStrictEqual(
        values.labels.map((one) => one.name),
        ["api", "bug", "ui"],
      )
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("offline, shows the description and says the comments were not read", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied
      yield* SubscriptionRef.update(fake.world, down)
      const plugin = yield* pluginClient(LinearPlugin)
      const page = yield* until(
        plugin.WatchIssue({ key: "ENG-7" }),
        (detail) => detail.commentsFailed !== null,
      )
      assert.strictEqual(page.item.issue.title, "Round VAT per line")
      assert.isTrue(page.item.issue.description.length > 0)
      assert.strictEqual(page.comments, null)
      assert.strictEqual(
        textKeyOf(page.commentsFailed ?? { literal: "" }),
        "linear.issue.comments.unreachable",
      )
      yield* SubscriptionRef.update(fake.world, up)
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )
})
