import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { type DataSourceStatus, dataSourceId, type RemoteFaultError } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { LIVE_KEY, SlackPlugin } from "../src/shared/index.ts"

/**
 * What a plugin of a remote service proves, on the sandbox of the example: the cases of
 * `remoteConformance` that ask for no event. The proof itself also wants a change told by a
 * notice, which the plugin has not yet.
 */

/** The project of the example, whose sandbox these tests run (on homes of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/slack", import.meta.url))
const LIVE = dataSourceId("slack", "live", LIVE_KEY)

const app = SandboxTestApp({ project: PROJECT, seed: "ready" })

const setup = Effect.gen(function* () {
  const sandbox = yield* sandboxClient
  const core = yield* coreClient
  const slack = yield* pluginClient(SlackPlugin)

  const statusWhen = (test: (status: DataSourceStatus) => boolean) =>
    until(core.WatchDataSources(), (all) => all.some((one) => one.id === LIVE && test(one))).pipe(
      Effect.map((all) => all.find((one) => one.id === LIVE) as DataSourceStatus),
    )
  const refresh = core.RefreshDataSource({ id: LIVE })
  const fault = (error: RemoteFaultError) =>
    sandbox.SetFault({ fault: { _tag: "Remote", plugin: "slack", latencyMs: 0, error } })
  const happen = (cue: string, args?: unknown) =>
    sandbox.Happen({ cue: `slack/${cue}`, ...(args === undefined ? {} : { args }) })
  const check = core.CheckPluginSettings({ plugin: "slack" })

  const first = yield* statusWhen((one) => one.state === "ok" && one.readAt !== null)
  /** The first good read after the one at `readAt`. */
  const readAfter = (readAt: number | null) =>
    statusWhen((one) => one.state === "ok" && (one.readAt ?? 0) > (readAt ?? 0))
  return { core, slack, first, statusWhen, readAfter, refresh, fault, happen, check }
})

const keyOf = (status: DataSourceStatus) => textKeyOf(status.message)

describe("slack, as a remote plugin", () => {
  it.live("names the workspace and me, then says that the token was revoked", () =>
    Effect.gen(function* () {
      const { slack, first, statusWhen, happen, check } = yield* setup
      assert.strictEqual(first.rows, 4)
      const good = yield* check
      assert.isTrue(good.ok)
      assert.deepStrictEqual(good.summary, {
        key: "slack.connect.connected",
        params: { workspace: "Acme", user: "ada" },
      })
      const state = yield* until(slack.WatchSlack(), (one) => one.who !== null)
      assert.deepStrictEqual(
        [state.who?.space.name, state.who?.me.name, state.appToken, state.missing],
        ["Acme", "ada", true, []],
      )

      yield* happen("token-revoked")
      const revoked = yield* check
      assert.isFalse(revoked.ok)
      assert.strictEqual(textKeyOf(revoked.summary), "core.connections.check.refused")
      const failing = yield* statusWhen((one) => one.state === "failing")
      assert.strictEqual(keyOf(failing), "core.connections.read.refused")
      assert.strictEqual(failing.rows, first.rows, "what it held stays")
    }).pipe(Effect.scoped, Effect.provide(app)),
  )

  it.live("says which scope is missing, and reads what it still may", () =>
    Effect.gen(function* () {
      const { slack, first, readAfter, statusWhen, happen, check } = yield* setup
      yield* happen("scope-missing")
      const read = yield* readAfter(first.readAt)
      // Without the private one.
      assert.strictEqual(read.rows, 3)
      const state = yield* until(slack.WatchSlack(), (one) => one.missing.length > 0)
      assert.deepStrictEqual(state.missing, ["groups:read"])
      assert.deepStrictEqual((yield* check).summary, {
        key: "slack.scope.missing",
        params: { scope: "groups:read" },
      })
      yield* happen("scope-missing", { scope: "channels:read" })
      const failing = yield* statusWhen((one) => one.state === "failing")
      assert.strictEqual(keyOf(failing), "slack.scope.missing")
    }).pipe(Effect.scoped, Effect.provide(app)),
  )

  it.live("tells refused, unreachable and limited apart, and keeps its rows", () =>
    Effect.gen(function* () {
      const { first, statusWhen, refresh, fault } = yield* setup
      yield* fault({ _tag: "Status", status: 401, retryAfterSeconds: null })
      yield* refresh
      const refused = yield* statusWhen((one) => one.state === "failing")
      assert.strictEqual(keyOf(refused), "core.connections.read.refused")

      yield* fault({ _tag: "Unreachable" })
      yield* refresh
      const unreachable = yield* statusWhen(
        (one) => keyOf(one) === "core.connections.read.unreachable",
      )
      assert.strictEqual(unreachable.rows, first.rows)

      yield* fault({ _tag: "Status", status: 429, retryAfterSeconds: 1 })
      yield* refresh
      const limited = yield* statusWhen((one) => one.state === "limited")
      assert.isNotNull(limited.nextAt)
      assert.strictEqual(limited.rows, first.rows)
    }).pipe(Effect.scoped, Effect.provide(app)),
  )

  it.live("holds nothing and says it read, then 250 channels, past its first page", () =>
    Effect.gen(function* () {
      const { first, statusWhen, readAfter, happen } = yield* setup
      yield* happen("empty")
      const empty = yield* readAfter(first.readAt)
      assert.deepStrictEqual([empty.rows, empty.message], [0, null])
      yield* happen("many", { count: 250 })
      const many = yield* statusWhen((one) => one.rows > 0)
      assert.strictEqual(many.rows, 250)
    }).pipe(Effect.scoped, Effect.provide(app)),
  )
})
