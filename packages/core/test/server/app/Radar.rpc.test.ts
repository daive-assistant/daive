import { type Collision, isRealClash, ME_GRANT, type RadarState } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { coreClient, HeldSessions, Scripted, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { commit, git, makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories, and a radar that reads twice before it shows: slower than the
// default 5 s.
vi.setConfig({ testTimeout: 90_000 })

/** `src/index.js` and `README.md` as the sandbox's `api` commits them: the clash conversations' base. */
const BASE = {
  "README.md": "# api\n\nThe API of the sandbox's made-up product.\n",
  "src/index.js": 'export const health = () => ({ status: "ok" })\n',
}

/** A repository `api` with two worktrees, `fix` and `sso`, each on a branch of its own. */
const repoAt = (root: string) =>
  Effect.gen(function* () {
    const { repo } = yield* makeRepo(root, "api")
    yield* commit(repo, BASE)
    yield* git(repo, ["worktree", "add", "--quiet", "-b", "fix", `${root}/fix`])
    yield* git(repo, ["worktree", "add", "--quiet", "-b", "sso", `${root}/sso`])
    return repo
  }).pipe(Effect.provide(WorkspacePortsAt(root)))

/** The radar once it shows a collision that `when` accepts. */
const collisionWhen = (when: (collision: Collision) => boolean = () => true) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const state = yield* first(client.WatchRadar(undefined), (state: RadarState) =>
      state.collisions.some(when),
    )
    const found = state.collisions.find(when)
    assert.isDefined(found)
    return found as Collision
  })

/** Releases `count` turns that hold on `cue`, as each comes to it. */
const release = (cue: string, count: number) =>
  Effect.gen(function* () {
    const hub = yield* Scripted
    let released = 0
    while (released < count) {
      if (yield* hub.releaseOne(cue)) released++
      else yield* Effect.sleep("10 millis")
    }
  })

describe("the collision radar", () => {
  it.live(
    "finds two sessions changing the same lines in two worktrees, and keeps it across a restart",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }),
        )
        const repo = yield* repoAt(root)
        const daive = TestApp({ home: `${root}/home` })

        const opened = yield* Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.AddWorkspace({ path: repo })
          const sessions = yield* HeldSessions
          const fix = yield* sessions.create({
            grant: ME_GRANT,
            cwd: `${root}/fix`,
            workspace: "api",
            title: "Fix",
          })
          const sso = yield* sessions.create({
            grant: ME_GRANT,
            cwd: `${root}/sso`,
            workspace: "api",
            title: "SSO",
          })
          assert.strictEqual((yield* sessions.get(fix.id)).workspace, "api")

          // Nothing yet: two folders, no change.
          const empty = yield* first(client.WatchRadar(undefined))
          assert.deepStrictEqual(empty.collisions, [])

          yield* client.SendToSession({ id: fix.id, text: "/conversation clash-a" })
          yield* client.SendToSession({ id: sso.id, text: "/conversation clash-b" })
          const collision = yield* collisionWhen()
          assert.strictEqual(collision.workspace, "api")
          const sides = [collision.a, collision.b]
          assert.sameMembers(
            sides.map((side) => side.folder),
            [`${root}/fix`, `${root}/sso`],
          )
          assert.sameMembers(
            sides.map((side) => side.branch),
            ["fix", "sso"],
          )
          assert.sameMembers(
            sides.flatMap((side) => side.sessions),
            [fix.id, sso.id],
          )
          assert.isNull(collision.told)
          // The lines of `src/index.js` raise it; the lines both only added to the README do not.
          const [index, readme] = collision.files
          assert.strictEqual(index?.path, "src/index.js")
          assert.strictEqual(index?.kind, "content")
          assert.deepStrictEqual(index?.blocks, [
            { a: { line: 1, lines: 1 }, b: { line: 1, lines: 1 }, bothAdded: false },
          ])
          assert.strictEqual(readme?.path, "README.md")
          assert.isFalse(readme !== undefined && isRealClash(readme))
          assert.isAtMost(collision.since, collision.checkedAt)

          // The repository is not written: no ref, no stash, no other worktree.
          assert.strictEqual(
            (yield* git(repo, ["for-each-ref", "--format=%(refname)"]))
              .trim()
              .split("\n")
              .toSorted()
              .join(","),
            "refs/heads/fix,refs/heads/main,refs/heads/sso,refs/remotes/origin/main",
          )
          return collision
        }).pipe(Effect.provide(daive), Effect.provide(WorkspacePortsAt(root)), Effect.scoped)

        const kept = JSON.parse(yield* fs.readFileString(`${root}/home/radar.json`))
        assert.deepStrictEqual(kept, {
          version: 1,
          collisions: [{ id: opened.id, since: opened.since, told: null }],
        })

        // Daive restarted: every session sleeps, and the collision is read again at once.
        yield* Effect.gen(function* () {
          const again = yield* collisionWhen((collision) => collision.id === opened.id)
          assert.strictEqual(again.since, opened.since)
          assert.strictEqual(again.seen, opened.seen)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("closes the collision once one side puts the lines of the base back", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }))
      const repo = yield* repoAt(root)
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.AddWorkspace({ path: repo })
        const sessions = yield* HeldSessions
        const fix = yield* sessions.create({
          grant: ME_GRANT,
          cwd: `${root}/fix`,
          workspace: "api",
        })
        const sso = yield* sessions.create({
          grant: ME_GRANT,
          cwd: `${root}/sso`,
          workspace: "api",
        })
        yield* client.SendToSession({ id: fix.id, text: "/conversation clash-a" })
        yield* client.SendToSession({ id: sso.id, text: "/conversation clash-b" })
        const collision = yield* collisionWhen()

        // The second turn of `clash-b` puts the base back; two clean readings close it.
        yield* release("clash-settle", 2)
        yield* client.SendToSession({ id: sso.id, text: "Put yours back." })
        yield* first(
          client.WatchRadar(undefined),
          (state: RadarState) => !state.collisions.some((one) => one.id === collision.id),
        )
        const kept = JSON.parse(yield* fs.readFileString(`${root}/home/radar.json`))
        assert.deepStrictEqual(kept.collisions, [])
      }).pipe(
        Effect.provide(TestApp({ home: `${root}/home` })),
        Effect.provide(WorkspacePortsAt(root)),
        Effect.scoped,
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
