import { WORKSPACE_KIND, WORKTREE_KIND, worktreeId } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { Catalog, Links, worktreeHref } from "../../../src/server/catalog/index.ts"
import { Workspaces } from "../../../src/server/workspaces/index.ts"
import { eventually, keyOf } from "../../helpers.ts"
import { git, makeRepo } from "../workspaces/repos.ts"
import { itemKind, ref, withCatalog } from "./catalogKit.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

describe("the core's target kinds", () => {
  it("gives a worktree's page, its branch's slashes kept", () => {
    assert.strictEqual(worktreeHref("api", "feat/x y"), "/workspaces/api/worktrees/feat/x%20y")
  })

  it.live("publishes every workspace and the worktrees of each, linked in it", () =>
    withCatalog((_, directory) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        const { repo } = yield* makeRepo(directory, "api")
        const workspace = yield* (yield* Workspaces).add({ path: repo })
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "feat/x", `${directory}/api-x`])

        const workspaces = yield* eventually(
          catalog.publishedOf(WORKSPACE_KIND),
          (all) => all.length === 1,
        )
        assert.deepStrictEqual(
          workspaces.map((one) => [one.ref.id, one.href, one.values.kind]),
          [[workspace.id, `/workspaces/${workspace.id}`, "git"]],
        )

        // The worktrees are read again when the workspaces change, then every 15 s.
        yield* (yield* Workspaces).recheck
        const id = worktreeId(workspace.id, "feat/x")
        const looked = yield* catalog.lookup([ref(WORKTREE_KIND, id)])
        const found = looked[0]
        assert.strictEqual(found?._tag, "Found")
        if (found?._tag !== "Found") return
        assert.deepStrictEqual(
          [found.snapshot.branch, found.snapshot.name, found.snapshot.values.owned],
          ["feat/x", "feat/x", false],
        )
        assert.deepStrictEqual(found.snapshot.workspace, {
          _tag: "Found",
          workspace: workspace.id,
          checkout: { _tag: "Existing", branch: "feat/x", path: `${directory}/api-x` },
        })
        const linked = yield* eventually(links.of(ref(WORKTREE_KIND, id)), (all) => all.length > 0)
        assert.deepStrictEqual(
          linked.map((link) => [link.relation, link.to]),
          [["in", ref(WORKSPACE_KIND, workspace.id)]],
        )

        const [gone] = yield* catalog.lookup([ref(WORKTREE_KIND, worktreeId(workspace.id, "nope"))])
        assert.strictEqual(
          gone?._tag === "Gone" ? keyOf(gone.reason) : null,
          "core.workspaces.worktreeMissing",
        )
      }).pipe(Effect.scoped),
    ),
  )

  it.live("guesses a link from a worktree whose branch a kind's mentions read", () =>
    withCatalog((_, directory) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        yield* catalog.registerTargetKind(
          "tracker",
          itemKind("tracker", "issue", {
            mentions: (branch) => (branch.startsWith("t-31-") ? ["T-31"] : []),
          }),
        )
        const { repo } = yield* makeRepo(directory, "api")
        const workspace = yield* (yield* Workspaces).add({ path: repo })
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "t-31-login", `${directory}/api-t`])
        yield* (yield* Workspaces).recheck

        const issue = ref("tracker.issue", "T-31")
        const found = yield* eventually(links.of(issue), (all) => all.length > 0)
        assert.deepStrictEqual(
          found.map((link) => [link.from, link.relation, link.certainty, link.source]),
          [
            [
              ref(WORKTREE_KIND, worktreeId(workspace.id, "t-31-login")),
              "mentions",
              "guessed",
              "tracker",
            ],
          ],
        )
      }).pipe(Effect.scoped),
    ),
  )
})
