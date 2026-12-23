import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import type { SpaceView } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"

// The real app, its sandbox and its seed: slower than the default under load.
vi.setConfig({ testTimeout: 40_000 })

/** The team's project, where Linear and GitLab live side by side. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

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
