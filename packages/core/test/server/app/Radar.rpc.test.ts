import {
  COLLISION_STARTED_EVENT,
  type Collision,
  type EventsView,
  exactIgnorePattern,
  isRealClash,
  ME_GRANT,
  type RadarState,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Schedule, Stream } from "effect"
import { coreClient, HeldSessions, Scripted, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"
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
          // Read while they still write, it holds the first file alone.
          const collision = yield* collisionWhen((it) => it.files.length === 2)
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

  it.live(
    "closes the collision once the side told to give way puts the lines of the base back",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }),
        )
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

          // Tell both: `clash-a` keeps its lines, and the message to `clash-b` waits for its turn
          // to end. Its second turn puts the base back; two clean readings close the collision.
          const keeps = collision.a.sessions.includes(fix.id) ? "a" : "b"
          const told = yield* client.TellCollision({
            id: collision.id,
            keeps,
            seen: collision.seen,
          })
          assert.deepStrictEqual(told.failed, [])
          yield* release("clash-settle", 2)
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

  it.live("gives the blocks, tells both sides who keeps the lines, and refuses a stale view", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }))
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
          title: "Fix token refresh",
        })
        const sso = yield* sessions.create({
          grant: ME_GRANT,
          cwd: `${root}/sso`,
          workspace: "api",
          title: "Add SSO login",
        })
        yield* client.SendToSession({ id: fix.id, text: "/conversation clash-a" })
        yield* client.SendToSession({ id: sso.id, text: "/conversation clash-b" })
        const collision = yield* collisionWhen()

        // The blocks' three parts, as the last check read them.
        const read = yield* client.ListCollisionBlocks({ id: collision.id })
        assert.strictEqual(read.seen, collision.seen)
        const index = read.blocks.find((block) => block.path === "src/index.js")
        assert.isDefined(index)
        const fixSide = collision.a.sessions.includes(fix.id) ? "a" : "b"
        const ssoSide = fixSide === "a" ? "b" : "a"
        assert.include(index?.[fixSide].text ?? "", "uptime")
        assert.include(index?.[ssoSide].text ?? "", "version")
        assert.strictEqual(index?.base?.text, 'export const health = () => ({ status: "ok" })')

        // A view of other blocks is refused, and tells nobody.
        const stale = yield* Effect.flip(
          client.TellCollision({ id: collision.id, keeps: fixSide, seen: "stale" }),
        )
        assert.strictEqual(keyOf(stale), "core.radar.changed")
        const unknown = yield* Effect.flip(client.ListCollisionBlocks({ id: "api:nothing" }))
        assert.strictEqual(keyOf(unknown), "core.radar.gone")
        assert.deepStrictEqual((yield* sessions.get(sso.id)).queued, [])

        // Fix keeps its lines: SSO is asked to put its own back, both while their turn goes on.
        const told = yield* client.TellCollision({
          id: collision.id,
          keeps: fixSide,
          seen: collision.seen,
        })
        assert.deepStrictEqual(told, { told: [sso.id, fix.id], failed: [] })
        const [toSso] = (yield* sessions.get(sso.id)).queued
        assert.include(
          toSso?.text ?? "",
          'in another worktree of this repository: "Fix token refresh", on the branch fix.',
        )
        assert.include(toSso?.text ?? "", '"src/index.js", your lines 1\n```\n<<<<<<< yours\n')
        assert.include(toSso?.text ?? "", ">>>>>>> Fix token refresh\n```")
        const [toFix] = (yield* sessions.get(fix.id)).queued
        assert.include(toFix?.text ?? "", "You keep these lines: go on.")
        assert.notInclude(toFix?.text ?? "", "uptime")
        const marked = yield* collisionWhen((one) => one.id === collision.id && one.told !== null)
        assert.strictEqual(marked.told?.keeps, fixSide)
        const kept = JSON.parse(yield* fs.readFileString(`${root}/home/radar.json`))
        assert.deepStrictEqual(kept.collisions, [
          { id: collision.id, since: collision.since, told: marked.told },
        ])
        return marked
      }).pipe(Effect.provide(daive), Effect.provide(WorkspacePortsAt(root)), Effect.scoped)

      // After a restart, the collision comes back with its `since` and its `told`.
      yield* Effect.gen(function* () {
        const again = yield* collisionWhen((collision) => collision.id === opened.id)
        assert.deepStrictEqual(again.told, opened.told)
        assert.strictEqual(again.since, opened.since)
      }).pipe(Effect.provide(daive), Effect.provide(WorkspacePortsAt(root)), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live(
    "closes a collision when its path is ignored, opens it again when that is undone, and watches nothing when switched off",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }),
        )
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
          const gone = (state: RadarState) =>
            !state.collisions.some((one) => one.id === collision.id)

          // `Ignore this file`: the one file that raised it leaves, and the collision with it.
          const before = (yield* client.WatchWorkspaces().pipe(Stream.runHead)).pipe(
            Option.flatMap((all) => Option.fromNullishOr(all.find((one) => one.id === "api"))),
          )
          assert.deepStrictEqual(Option.getOrNull(before)?.radar, { watch: true, ignore: [] })
          const ignored = { watch: true, ignore: [exactIgnorePattern("src/index.js")] }
          yield* client.UpdateWorkspace({ id: "api", radar: ignored })
          yield* first(client.WatchRadar(undefined), gone)

          // Undo: the radar reads again at once, and the collision comes back.
          yield* client.UpdateWorkspace({ id: "api", radar: { watch: true, ignore: [] } })
          const again = yield* collisionWhen((one) => one.id === collision.id)
          assert.isAtLeast(again.since, collision.since)

          // Switched off, the workspace is not watched at all.
          yield* client.UpdateWorkspace({ id: "api", radar: { watch: false, ignore: [] } })
          const off = yield* first(
            client.WatchRadar(undefined),
            (state: RadarState) => gone(state) && state.folders.length === 0,
          )
          assert.deepStrictEqual(off.collisions, [])
        }).pipe(
          Effect.provide(TestApp({ home: `${root}/home` })),
          Effect.provide(WorkspacePortsAt(root)),
          Effect.scoped,
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
  it.live(
    "keeps home the code of a side when any session of its folder read from outside, not only its lead",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-radar-" }),
        )
        const repo = yield* repoAt(root)
        yield* Effect.gen(function* () {
          const client = yield* coreClient
          yield* client.AddWorkspace({ path: repo })
          const sessions = yield* HeldSessions
          // A session of `fix`'s folder that read content from outside, opened first: not the lead.
          const reader = yield* sessions.create({
            grant: ME_GRANT,
            cwd: `${root}/fix`,
            workspace: "api",
            title: "Read an issue",
            readOutside: true,
          })
          const fix = yield* sessions.create({
            grant: ME_GRANT,
            cwd: `${root}/fix`,
            workspace: "api",
            title: "Fix token refresh",
          })
          const sso = yield* sessions.create({
            grant: ME_GRANT,
            cwd: `${root}/sso`,
            workspace: "api",
            title: "Add SSO login",
          })
          yield* client.SendToSession({ id: fix.id, text: "/conversation clash-a" })
          yield* client.SendToSession({ id: sso.id, text: "/conversation clash-b" })
          const collision = yield* collisionWhen()
          const fixSide = collision.a.sessions.includes(fix.id) ? "a" : "b"
          assert.deepStrictEqual(collision[fixSide].sessions, [fix.id, reader.id])
          assert.isFalse((yield* sessions.get(fix.id)).readOutside)

          // The event of its start is marked as read from outside.
          const [started] = yield* first(
            client.WatchEvents({ filter: { names: [COLLISION_STARTED_EVENT] } }),
          ).pipe(
            Effect.map((view: EventsView) => view.events),
            Effect.repeat({
              until: (events) => events.length > 0,
              schedule: Schedule.spaced("200 millis"),
            }),
          )
          assert.strictEqual(started?.trust, "outside")

          // Fix keeps its lines: SSO gets where they are, never their code.
          yield* client.TellCollision({ id: collision.id, keeps: fixSide, seen: collision.seen })
          const [toSso] = (yield* sessions.get(sso.id)).queued
          assert.include(toSso?.text ?? "", "(not shown: that session read content from outside)")
          assert.notInclude(toSso?.text ?? "", "uptime")
        }).pipe(
          Effect.provide(TestApp({ home: `${root}/home` })),
          Effect.provide(WorkspacePortsAt(root)),
          Effect.scoped,
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
