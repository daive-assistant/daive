import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { dataSourceId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schedule } from "effect"
import { MANY } from "../src/sandbox/world.ts"
import { ISSUE_KIND, LinearPlugin } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

const SYNCED = dataSourceId("linear", "synced", "all")

describe("the sandbox of the Linear plugin", () => {
  it.live("connects `ready` to its fake Linear, and its cues move what the plugin reads", () =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      const core = yield* coreClient
      const linear = yield* pluginClient(LinearPlugin)

      // The seed points the plugin at the fake, on the loopback, its key in the vault.
      const info = yield* sandbox.ListSandboxInfo()
      assert.match(info.remotes.linear ?? "", /^http:\/\/127\.0\.0\.1:\d+$/)
      const check = yield* core.CheckPluginSettings({ plugin: "linear" })
      assert.isTrue(check.ok)
      assert.strictEqual(textKeyOf(check.summary ?? { literal: "" }), "linear.check.writes")
      assert.deepStrictEqual(
        (yield* sandbox.ListCues())
          .filter((cue) => cue.plugin === "linear")
          .map((cue) => cue.name)
          .sort(),
        [
          "issue-assigned",
          "issue-canceled",
          "issue-commented",
          "issue-description-edited",
          "issue-moved-team",
          "issue-state-changed",
          "issue-unblocked",
          "linear-down",
          "linear-key-read-only",
          "linear-rate-limited",
          "linear-up",
          "many",
        ],
      )

      // Its sixty issues, ENG's and WEB's, each placed.
      const all = yield* until(
        linear.WatchIssues({ view: "all", filter: "" }),
        (page) => page.total === 60,
      )
      const item = (key: string) => all.items.find((one) => one.issue.key === key)
      assert.strictEqual(item("ENG-41")?.stage, "blocked")
      assert.deepStrictEqual(item("ENG-41")?.blockedBy, ["ENG-40"])
      // Its blocker is one of its links in the core.
      const [blocked, blocker] = [item("ENG-41")?.issue.id ?? "", item("ENG-40")?.issue.id ?? ""]
      yield* core.ListLinks({ target: { kind: ISSUE_KIND, id: blocked } }).pipe(
        Effect.repeat({
          schedule: Schedule.spaced("20 millis"),
          until: (links) =>
            links.some(
              ({ link }) => link.relation === "linear.blocked_by" && link.to.id === blocker,
            ),
        }),
        Effect.timeout("10 seconds"),
      )
      assert.strictEqual(item("ENG-44")?.stage, "refine")
      assert.strictEqual(item("ENG-1")?.stage, "triage")
      assert.strictEqual(item("ENG-7")?.stage, "started")
      assert.strictEqual(item("ENG-2")?.stage, null)
      const mine = yield* until(
        linear.WatchIssues({ view: "mine", filter: "" }),
        (page) => page.total > 0,
      )
      assert.isTrue(mine.items.every((one) => one.issue.mine))

      // A relation to a person of Linear shows and finds them by their name.
      const people = yield* core.ListRelationItems({ kind: "linear.user.row", search: "ada" })
      assert.deepStrictEqual(
        people.map((one) => one.label),
        ["Ada Lovelace"],
      )

      // Linear out of reach: the copy stays, the source says why.
      yield* sandbox.Happen({ cue: "linear-down" })
      const down = yield* until(core.WatchDataSources(), (all) =>
        all.some((one) => one.id === SYNCED && one.state === "failing"),
      )
      const failing = down.find((one) => one.id === SYNCED)
      assert.strictEqual(
        textKeyOf(failing?.message ?? { literal: "" }),
        "core.connections.read.unreachable",
      )
      assert.strictEqual(
        (yield* until(linear.WatchIssues({ view: "all", filter: "" }), () => true)).total,
        60,
      )
      yield* sandbox.Happen({ cue: "linear-up" })

      // 1,200 issues more: the copy takes them, a few reads later.
      yield* sandbox.Happen({ cue: "many" })
      const grown = yield* until(
        linear.WatchIssues({ view: "all", filter: "" }),
        (page) => page.total === 60 + MANY,
      )
      assert.strictEqual(grown.items.length, 500)

      // Linear asks to slow down: the plugin waits until its hour starts again.
      yield* sandbox.Happen({ cue: "linear-rate-limited" })
      const slowed = yield* until(
        linear.WatchLinear(),
        (state) => state._tag === "Ready" && state.pausedUntil !== null,
      )
      assert.isTrue(slowed._tag === "Ready" && (slowed.pausedUntil ?? 0) > Date.now())
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" }))),
  )
})
