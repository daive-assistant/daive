import {
  type ActionDef,
  type AttentionItem,
  type AttentionView,
  COLLISION_CLEARED_EVENT,
  COLLISION_STARTED_EVENT,
  CORE_RPC_PATH,
  type Collision,
  type EventsView,
  exactIgnorePattern,
  literal,
  ME_GRANT,
  type RadarState,
  type RuleSpec,
  TriggerRpcs,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, Schedule, Stream } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Catalog } from "../../../src/server/catalog/index.ts"
import {
  accessHeaders,
  coreClient,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { commit, git, makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories, and a radar that reads twice before it shows.
vi.setConfig({ testTimeout: 90_000 })

const BASE = {
  "README.md": "# api\n\nThe API of the sandbox's made-up product.\n",
  "src/index.js": 'export const health = () => ({ status: "ok" })\n',
}

/** A repository `api` with two worktrees, `fix` and `sso`. */
const repoAt = (root: string) =>
  Effect.gen(function* () {
    const { repo } = yield* makeRepo(root, "api")
    yield* commit(repo, BASE)
    yield* git(repo, ["worktree", "add", "--quiet", "-b", "fix", `${root}/fix`])
    yield* git(repo, ["worktree", "add", "--quiet", "-b", "sso", `${root}/sso`])
    return repo
  }).pipe(Effect.provide(WorkspacePortsAt(root)))

/** The automations over the app's socket, as the Automations page speaks. */
const triggersClient = Effect.gen(function* () {
  const address = yield* HttpServer.addressFormattedWith((it) => Effect.succeed(it))
  const access = yield* accessHeaders
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    ),
  )
  return yield* RpcClient.make(TriggerRpcs).pipe(Effect.provide(protocol))
})

/** The action `quick` of the kind `probe`: it needs no target and ends at once. */
const quick: ActionDef = {
  name: "quick",
  label: literal("quick"),
  description: literal("quick"),
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "read",
  issues: [],
}
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  definitions: Stream.concat(Stream.make([quick]), Stream.never),
  start: () => Effect.void,
}

/** My rule on the start of a collision. */
const rule: RuleSpec = {
  id: "r-1",
  name: "Clash",
  enabled: true,
  on: [COLLISION_STARTED_EVENT],
  where: {},
  subject: { kind: "probe", name: "quick" },
  inputs: {},
}

/** The cue the turn of the side told to give way holds on, so that the desk is seen meanwhile. */
const TOLD = "clash-told"

/**
 * The one that does not give way: it rewrites the lines of `clash-a` its own way, then, told to
 * put them back, holds on `clash-told` and says it keeps them.
 */
const stubborn = conversation("stubborn", {
  turns: [
    [
      step.writeFile(
        "src/index.js",
        'export const health = () => ({ status: "ok", version: "1.4.0" })\n',
      ),
      step.say("Done: `health()` gives the version."),
      step.waitCue({ name: "clash-settle" }),
    ],
    [step.waitCue({ name: TOLD }), step.say("These lines stay as they are.")],
  ],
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

const collisionLine = (view: AttentionView) =>
  view.items.find((item: AttentionItem) => item.source._tag === "Collision")

const eventsOf = (name: string) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchEvents({ filter: { names: [name] } })).pipe(
      Effect.map((view: EventsView) => view.events),
    ),
  )

describe("the collisions of two worktrees on the desk and as events", () => {
  it.live(
    "is one event per collision that a rule starts once, a line of the desk that leaves with my word and comes back, and a clear event when it ends",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-collision-events-" }),
        )
        const repo = yield* repoAt(root)
        const daive = TestApp({ home: `${root}/home`, conversations: [stubborn] })
        const prepare = Effect.gen(function* () {
          const catalog = yield* Catalog
          yield* catalog.registerActionKind("probe", probeKind)
        })

        const opened = yield* Effect.gen(function* () {
          yield* prepare
          const client = yield* coreClient
          const triggers = yield* triggersClient
          yield* client.AddWorkspace({ path: repo })
          yield* triggers.SaveRule({ rule, alone: null })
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
          yield* client.SendToSession({ id: sso.id, text: "/conversation stubborn" })
          const state = yield* first(
            client.WatchRadar(undefined),
            (it: RadarState) => it.collisions.length > 0,
          )
          const collision = state.collisions[0] as Collision

          // One event for the collision, never one per side, and it carries its lead sessions.
          const [started, ...more] = yield* eventsOf(COLLISION_STARTED_EVENT)
          assert.deepStrictEqual(more, [])
          assert.strictEqual(started?.key, `${collision.id}@${collision.since}:started`)
          assert.strictEqual(started?.trust, "own")
          assert.deepStrictEqual(started?.data, {
            collision: collision.id,
            workspace: "api",
            a: collision.a.sessions[0] ?? "",
            b: collision.b.sessions[0] ?? "",
            files: collision.files.length + collision.moreFiles,
            paths: collision.files.map((file) => file.path),
          })

          // The rule on it starts once.
          const fired = yield* first(triggers.WatchAutomations(), (view) =>
            view.firings.some((one) => one.event.name === COLLISION_STARTED_EVENT),
          )
          assert.strictEqual(
            fired.firings.filter((one) => one.event.name === COLLISION_STARTED_EVENT).length,
            1,
          )

          // The desk has its line, in the group of what is done and unread, and opens its card.
          const line = collisionLine(
            yield* first(
              client.WatchAttention(),
              (view: AttentionView) => collisionLine(view) !== undefined,
            ),
          )
          assert.strictEqual(line?.id, `collision:${collision.id}@${collision.since}`)
          assert.deepStrictEqual(
            [line?.group, line?.tier, line?.done],
            ["review", "review", "hide"],
          )
          assert.deepStrictEqual(line?.source, { _tag: "Collision", id: collision.id })

          // Both turns end, the lines are still there: I tell both, `fix` keeps its lines and
          // `sso`, told to put its own back, says it keeps them.
          yield* release("clash-settle", 2)
          const keeps = collision.a.sessions.includes(fix.id) ? "a" : "b"
          const fresh = (yield* first(client.WatchRadar(undefined))).collisions[0] as Collision
          yield* client.TellCollision({ id: collision.id, keeps, seen: fresh.seen })
          // While `sso`'s told turn holds, the collision is in the sessions' hands: off the desk.
          const hub = yield* Scripted
          yield* Effect.sleep("10 millis").pipe(
            Effect.repeat({ until: () => hub.waitedFor.includes(TOLD) }),
          )
          yield* first(
            client.WatchAttention(),
            (view: AttentionView) => collisionLine(view) === undefined,
          )
          assert.isTrue(hub.waitedFor.includes(TOLD))
          yield* release(TOLD, 1)
          // Told, and both rest again with the lines still clashing: the line comes back, saying so.
          const again = collisionLine(
            yield* first(client.WatchAttention(), (view: AttentionView) => {
              const found = collisionLine(view)
              return found !== undefined && keyOf(found.why) === "core.attention.why.collisionTold"
            }),
          )
          assert.strictEqual(again?.id, line?.id)
          return collision
        }).pipe(Effect.provide(daive), Effect.provide(WorkspacePortsAt(root)), Effect.scoped)

        // Daive restarted: the collision shows again with its `since`, and is not told again.
        yield* Effect.gen(function* () {
          yield* prepare
          const client = yield* coreClient
          const triggers = yield* triggersClient
          yield* first(client.WatchRadar(undefined), (it: RadarState) =>
            it.collisions.some((one) => one.id === opened.id),
          )
          yield* Effect.sleep("1 second")
          assert.strictEqual((yield* eventsOf(COLLISION_STARTED_EVENT)).length, 1)
          const view = yield* first(triggers.WatchAutomations())
          assert.strictEqual(
            view.firings.filter((one) => one.event.name === COLLISION_STARTED_EVENT).length,
            1,
          )

          // The file it clashes on is ignored: it ends, told once as resolved, and leaves the desk.
          yield* client.UpdateWorkspace({
            id: "api",
            radar: { watch: true, ignore: [exactIgnorePattern("src/index.js")] },
          })
          const [cleared, ...rest] = yield* eventsOf(COLLISION_CLEARED_EVENT).pipe(
            Effect.repeat({
              until: (events) => events.length > 0,
              schedule: Schedule.spaced("200 millis"),
            }),
          )
          assert.deepStrictEqual(rest, [])
          assert.strictEqual(cleared?.key, `${opened.id}@${opened.since}:cleared`)
          assert.strictEqual(cleared?.data.reason, "resolved")
          yield* first(
            client.WatchAttention(),
            (view: AttentionView) => collisionLine(view) === undefined,
          )
          // The rule is on the start alone.
          assert.strictEqual(
            (yield* first(triggers.WatchAutomations())).firings.filter(
              (one) => one.event.name === COLLISION_CLEARED_EVENT,
            ).length,
            0,
          )
        }).pipe(Effect.provide(daive), Effect.provide(WorkspacePortsAt(root)), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
