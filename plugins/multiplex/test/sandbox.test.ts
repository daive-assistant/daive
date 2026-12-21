import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import { type Plugin, type Session, sessionActivityOf } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import { WALL_SESSIONS } from "../src/sandbox/index.ts"

// The real app, its sandbox and its seeds: slower than the default under load.
vi.setConfig({ testTimeout: 120_000 })

/** The team's project with Multiplex: agents, GitLab, scripts and the wall. */
const FIXTURE = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** How many processes the wall's seed may keep at work at once. */
const AT_WORK = 6

const onWall = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(Effect.provide(SandboxTestApp({ project: FIXTURE, seed: "wall" })), Effect.scoped)

const titled = (sessions: ReadonlyArray<Session>) => new Set(sessions.map((one) => one.title))

describe("the wall's sandbox", () => {
  it.live(
    "loads the plugin, its cues and the seed `wall`: seven sessions, six at work at most",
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
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  )
})
