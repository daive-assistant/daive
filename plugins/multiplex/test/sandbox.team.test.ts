import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import {
  Allow,
  admit,
  keyedAfter,
  type Plugin,
  type QueueView,
  type Session,
  SessionsMessages,
  sessionActivityOf,
  type WorkNode,
} from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { askOf } from "@daive/sdk/web"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { HELD_FOR_MS, THIRTY_MORE, WALL_SESSIONS } from "../src/sandbox/index.ts"
import {
  doneOf,
  heldRunsOf,
  heldWhyOf,
  tilesOf,
  type WallTile,
  withSession,
} from "../src/web/model/roots.ts"
import { KEPT } from "../src/web/model/seats.ts"

// The real app, its sandbox and its seeds: slower than the default under load.
vi.setConfig({ testTimeout: 120_000 })

/** The team's project with Multiplex: agents, GitLab, scripts and the wall. */
const FIXTURE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** How many processes the wall's seed may keep at work at once. */
const AT_WORK = 6

const onWall = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(Effect.provide(SandboxTestApp({ project: FIXTURE, seed: "wall" })), Effect.scoped)

const titled = (sessions: ReadonlyArray<Session>) => new Set(sessions.map((one) => one.title))

const NO_IDLE: ReadonlyMap<string, number> = new Map()

/** The wall's tiles as the page makes them, each time the tree of work changes. */
const wallTiles = Effect.gen(function* () {
  const core = yield* coreClient
  return core.WatchWork({ root: { _tag: "Live", recentMs: KEPT } }).pipe(
    Stream.scan((): ReadonlyMap<string, WorkNode> => new Map(), keyedAfter),
    Stream.drop(1),
    Stream.map((nodes) => tilesOf([...nodes.values()], NO_IDLE)),
  )
})

/** The nodes of the tree of work, each time it changes. */
const workNodes = Effect.gen(function* () {
  const core = yield* coreClient
  return core.WatchWork({ root: { _tag: "Live", recentMs: KEPT } }).pipe(
    Stream.scan((): ReadonlyMap<string, WorkNode> => new Map(), keyedAfter),
    Stream.drop(1),
    Stream.map((nodes) => [...nodes.values()]),
  )
})

/** The review of `team/api!42`: a run whose own session fans out to four subagents. */
const isFanout = (tile: WallTile) =>
  tile.id.startsWith("run:") && tile.session !== null && tile.children.length === 4

/** « List the kinds of targets », ended: a run without a session. */
const isListTargets = (tile: WallTile) =>
  tile.id.startsWith("run:") && tile.session === null && tile.state === "done"

describe("the wall's sandbox", () => {
  it.live(
    "loads the plugin, its cues and the seed `wall`: seven sessions, six at work at most, its roots, and one that waits for its place",
    () =>
      onWall(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const plugins = yield* until(core.WatchPlugins(), (all: ReadonlyArray<Plugin>) =>
            all.some((one) => one.manifest.id === "multiplex"),
          )
          const multiplex = plugins.find((one) => one.manifest.id === "multiplex")
          assert.strictEqual(multiplex?.state, "active")
          assert.isTrue(multiplex?.web)
          assert.isFalse(multiplex?.server)

          const cues = (yield* sandbox.ListCues()).map((cue) => cue.id)
          for (const cue of [
            "wall-sessions",
            "wall-roots",
            "wall-arrive",
            "wall-ask",
            "wall-seventh",
            "wall-thirty",
          ]) {
            assert.include(cues, `multiplex/${cue}`)
          }

          const names = WALL_SESSIONS.map((one) => one.name)
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) => {
            const seen = titled(all)
            const asking = all.find((one) => one.title === "pairing-notes")
            return names.every((name) => seen.has(name)) && (asking?.pending.length ?? 0) > 0
          })
          const working = sessions.filter((one) => sessionActivityOf(one) === "working")
          assert.isAtMost(working.length, AT_WORK)
          const asks = sessions.find((one) => one.title === "pairing-notes")
          assert.strictEqual(asks === undefined ? null : sessionActivityOf(asks), "waiting")

          // The roots: the review fans out to four subagents, one tile with four marks, two of
          // them done fast; the script that lists the kinds of targets has its tile, ended.
          const tiles = yield* until(
            yield* wallTiles,
            (all) =>
              all.some((tile) => isFanout(tile) && doneOf(tile.children).done === 2) &&
              all.some(isListTargets),
            "90 seconds",
          )
          const fanout = tiles.find(isFanout)
          assert.strictEqual(fanout?.state, "working")
          assert.deepStrictEqual(
            fanout?.children.map((child) => child.kind),
            ["agent", "agent", "agent", "agent"],
          )
          assert.strictEqual(tiles.filter(isFanout).length, 1)

          // « Review and tell me » waits in Up next, never a tile, and says why: not before an hour.
          const work = yield* until(yield* workNodes, (all) => heldRunsOf(all).length > 0)
          const [held] = heldRunsOf(work)
          assert.deepStrictEqual(held?.title, literal("Review and tell me"))
          assert.isFalse(
            tilesOf(work, NO_IDLE).some((tile) => tile.id === held?.id),
            "a held run is no tile",
          )
          const runId = held?.id.slice("run:".length) ?? ""
          const queue = yield* until(core.WatchQueue(), (view: QueueView) =>
            view.state.runs.some((run) => run.id === runId),
          )
          const notBefore = queue.state.runs.find((run) => run.id === runId)?.hold?.notBefore ?? 0
          assert.isAbove(notBefore, Date.now() + HELD_FOR_MS / 2)
          const reasons = admit(queue.state, Date.now()).held.get(runId) ?? []
          assert.deepStrictEqual(heldWhyOf(reasons, held as WorkNode), {
            key: "multiplex.notBefore",
            params: { at: notBefore },
          })

          // A seventh session at work: the run that opens it lets its first message through
          // the places, so it works. Then a message of mine to a session that ended, while
          // seven work: it waits for its place, and its tile says so, with why.
          yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            ["bump-node-24", "changelog"].every((title) => {
              const one = all.find((session) => session.title === title)
              return one !== undefined && sessionActivityOf(one) !== "working"
            }),
          )
          yield* sandbox.Happen({ cue: "multiplex/wall-seventh" })
          yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.title === "types-sweep" && sessionActivityOf(one) === "working"),
          )
          const ended = sessions.find((one) => one.title === "bump-node-24")
          yield* core.SendToSession({ id: ended?.id ?? "", text: "Bump it to 26 as well." })
          const late = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === ended?.id && (one.awaitsPlace ?? null) !== null),
          )
          const waits = late.find((one) => one.id === ended?.id)
          const root = (yield* until(yield* wallTiles, (all) =>
            all.some((tile) => tile.session === waits?.id),
          )).find((tile) => tile.session === waits?.id)
          const told =
            root === undefined || waits === undefined
              ? null
              : withSession(root, waits, NO_IDLE, Date.now())
          assert.strictEqual(told?.state, "waiting")
          assert.strictEqual(
            told?.why !== null && told?.why !== undefined && "key" in told.why
              ? told.why.key
              : null,
            "core.sessions.tooManyProcesses",
          )

          // Thirty sessions: the 23 more wait for my first message, and open no process.
          yield* sandbox.Happen({ cue: "multiplex/wall-thirty" })
          const thirty = yield* until(
            core.WatchSessions(),
            (all: ReadonlyArray<Session>) =>
              all.filter((one) => one.title.startsWith("batch-")).length === THIRTY_MORE,
            "90 seconds",
          )
          const batch = thirty.filter((one) => one.title.startsWith("batch-"))
          assert.isTrue(batch.every((one) => !one.started && sessionActivityOf(one) !== "working"))
          assert.isAtLeast(thirty.length, 30)
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live(
    "answers `wall-asks` as its small tile does, says another tab's answer came too late, and never offers Allow on a long command or an edit",
    () =>
      onWall(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          yield* sandbox.Happen({ cue: "multiplex/wall-asks-long" })
          yield* sandbox.Happen({ cue: "multiplex/wall-asks-edit" })
          const asking = yield* until(
            core.WatchSessions(),
            (all: ReadonlyArray<Session>) =>
              ["pairing-notes", "migrate-db", "token-expiry"].every(
                (title) => (all.find((one) => one.title === title)?.pending.length ?? 0) > 0,
              ),
            "90 seconds",
          )
          const of = (title: string) => asking.find((one) => one.title === title)

          // Its small tile offers Allow only for a request a compact card shows whole.
          const pairing = of("pairing-notes")
          const asked = pairing?.pending[0]
          assert.strictEqual(asked === undefined ? null : askOf(asked), "simple")
          for (const title of ["migrate-db", "token-expiry"]) {
            const request = of(title)?.pending[0]
            assert.strictEqual(request === undefined ? null : askOf(request), "read")
          }
          assert.strictEqual(of("token-expiry")?.pending[0]?.tool, "Edit")

          // Allowed from the small tile: the answer goes to the request it shows, and it settles.
          const answer = core.AnswerPermission({
            id: pairing?.id ?? "",
            requestId: asked?.id ?? "",
            decision: new Allow(),
          })
          yield* answer
          yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === pairing?.id && one.pending.length === 0),
          )
          // A second tab answers the same request: refused, which its card says as `Answered elsewhere`.
          const again = yield* Effect.flip(answer)
          const said: unknown = "message" in again ? again.message : null
          assert.deepStrictEqual(said, SessionsMessages.text("notAsked"))
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  )
})
