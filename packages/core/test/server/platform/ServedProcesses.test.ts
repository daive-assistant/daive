import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Text } from "@daive/sdk/contracts"
import type { ServedIdle, ServedProcessOptions } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  Cause,
  Context,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Redacted,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { TestClock } from "effect/testing"
import {
  Home,
  PLUGINS_DATA_FOLDER,
  Redactor,
  SERVED_FILE,
  ServedProcesses,
} from "../../../src/server/platform/index.ts"
import { answers, untilIdle } from "../../../src/server/platform/ServedProcesses.ts"
import { beatsIn, IDLE_START, idleBeat, idleOver } from "../../../src/server/platform/servedIdle.ts"

const SERVE = fileURLToPath(new URL("../../fixtures/served/serve.mjs", import.meta.url))

/** Whether the process (or the group, negative) `target` is still there. */
const alive = (target: number): boolean => {
  try {
    process.kill(target, 0)
    return true
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

/** Waits until `target` is gone, 5 s at most: whether it went. */
const gone = (target: number) =>
  Effect.gen(function* () {
    for (let i = 0; i < 100 && alive(target); i++) yield* Effect.sleep("50 millis")
    return !alive(target)
  })

/** A folder of its own, short: a socket's path has about a hundred characters at most. */
const shortFolder = Effect.acquireRelease(
  Effect.sync(() => mkdtempSync(join(tmpdir(), "sp-"))),
  (folder) => Effect.sync(() => rmSync(folder, { recursive: true, force: true })),
)

/** What the fixture is started with, in `folder`. */
const optionsIn = (
  folder: string,
  flags: ReadonlyArray<string> = [],
  more: Partial<ServedProcessOptions> = {},
): ServedProcessOptions => ({
  name: "fixture",
  command: process.execPath,
  args: [SERVE, join(folder, "s.sock"), ...flags],
  env: { HOME: folder },
  socket: join(folder, "s.sock"),
  health: "/healthz",
  ...more,
})

/** The core's processes on a home of their own, with a beat of 50 ms. */
const servedIn = (home: string) =>
  ServedProcesses.layerWith({ beat: "50 millis" }).pipe(
    Layer.provideMerge(Layer.merge(Home.layerAt(home), Redactor.layer)),
    Layer.provideMerge(NodeServices.layer),
  )

/** The lines of the file of `plugin`'s processes, in `home`. */
const linesOf = (home: string, plugin: string): ReadonlyArray<{ readonly pid: number }> => {
  const file = join(home, PLUGINS_DATA_FOLDER, plugin, SERVED_FILE)
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as { processes: Array<{ pid: number }> }).processes
    : []
}

/** Runs `body` with the core's processes on a temporary home. */
const withServed = <A, E>(
  body: (
    served: ServedProcesses["Service"],
    folders: { readonly home: string; readonly folder: string },
  ) => Effect.Effect<A, E, Scope.Scope>,
) =>
  Effect.gen(function* () {
    const home = yield* shortFolder
    const folder = yield* shortFolder
    const served = Context.get(yield* Layer.build(servedIn(home)), ServedProcesses)
    return yield* body(served, { home, folder })
  }).pipe(Effect.scoped)

/** The text of a refusal: its key and its parameters. */
const refusalOf = <A>(exit: Exit.Exit<A, unknown>): Text => {
  assert.isTrue(Exit.isFailure(exit))
  const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
  return (error as { readonly message: Text }).message
}

describe("ServedProcesses", () => {
  it.live(
    "starts it in a group of its own, ready once its health answers, and stops the whole group",
    () =>
      withServed((served, { home, folder }) =>
        Effect.gen(function* () {
          const running = yield* served.start("probe", optionsIn(folder, ["--child"]))
          assert.isTrue(yield* answers(join(folder, "s.sock"), "/healthz"))
          const child = Number(readFileSync(join(folder, "s.sock.child"), "utf8"))
          assert.isTrue(alive(running.pid) && alive(child))
          assert.deepStrictEqual(
            linesOf(home, "probe").map((line) => line.pid),
            [running.pid],
          )
          assert.match(yield* running.output, /listening/)

          yield* running.stop
          assert.isTrue(yield* gone(-running.pid))
          assert.isFalse(alive(child))
          assert.deepStrictEqual((yield* running.ended)._tag, "Stopped")
          assert.deepStrictEqual(linesOf(home, "probe"), [])
        }),
      ),
    20_000,
  )

  it.live(
    "kills one that ignores SIGTERM after 3 seconds",
    () =>
      withServed((served, { folder }) =>
        Effect.gen(function* () {
          const running = yield* served.start("probe", optionsIn(folder, ["--stubborn"]))
          const before = Date.now()
          yield* running.stop
          const took = Date.now() - before
          assert.isAtLeast(took, 2_900)
          assert.isTrue(yield* gone(-running.pid))
          assert.match(yield* running.output, /SIGTERM ignored/)
        }),
      ),
    20_000,
  )

  it.live(
    "refuses one whose health never answers, with the end of what it wrote, scrubbed",
    () =>
      withServed((served, { home, folder }) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            Effect.scoped(
              served.start("probe", optionsIn(folder, ["--never-ready"], { ready: "1 second" })),
            ),
          )
          const message = refusalOf(exit)
          assert.strictEqual("key" in message ? message.key : null, "core.platform.servedNotReady")
          const output = String("params" in message ? message.params?.output : "")
          assert.match(output, /starting/)
          assert.match(output, /Authorization: •••/)
          assert.notMatch(output, /a-token-of-the-fixture/)
          assert.deepStrictEqual(linesOf(home, "probe"), [])
        }),
      ),
    20_000,
  )

  it.live(
    "refuses one that ends before it answers",
    () =>
      withServed((served, { folder }) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            Effect.scoped(served.start("probe", optionsIn(folder, ["--exit"]))),
          )
          const message = refusalOf(exit)
          assert.strictEqual(
            "key" in message ? message.key : null,
            "core.platform.servedEndedEarly",
          )
        }),
      ),
    20_000,
  )

  it.live(
    "stops it with the scope it was started in",
    () =>
      withServed((served, { home, folder }) =>
        Effect.gen(function* () {
          const scope = yield* Scope.make()
          const running = yield* Scope.provide(scope)(
            served.start("probe", optionsIn(folder, ["--child"])),
          )
          const child = Number(readFileSync(join(folder, "s.sock.child"), "utf8"))
          yield* Scope.close(scope, Exit.void)
          assert.isTrue(yield* gone(-running.pid))
          assert.isFalse(alive(child))
          assert.deepStrictEqual(linesOf(home, "probe"), [])
        }),
      ),
    20_000,
  )

  it.live(
    "gives it the environment it was given, and refuses a secret",
    () =>
      withServed((served, { folder }) =>
        Effect.gen(function* () {
          const before = process.env.DAIVE_SERVER_ONLY
          process.env.DAIVE_SERVER_ONLY = "of-the-server-alone"
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (before === undefined) delete process.env.DAIVE_SERVER_ONLY
              else process.env.DAIVE_SERVER_ONLY = before
            }),
          )
          const file = join(folder, "env.json")
          const running = yield* served.start(
            "probe",
            optionsIn(folder, ["--env", file], { env: { HOME: folder, DAIVE_PROBE: "yes" } }),
          )
          const env = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>
          assert.strictEqual(env.DAIVE_PROBE, "yes")
          assert.isUndefined(env.DAIVE_SERVER_ONLY)
          yield* running.stop

          const secret = yield* Effect.exit(
            Effect.scoped(
              served.start(
                "probe",
                optionsIn(folder, [], { env: { TOKEN: Redacted.make("a-secret-value") } }),
              ),
            ),
          )
          assert.isTrue(Exit.isFailure(secret) && Cause.hasDies(secret.cause))
        }),
      ),
    20_000,
  )

  it.live(
    "stops on its own once nobody uses it, and not while someone does",
    () =>
      withServed((served, { home, folder }) =>
        Effect.gen(function* () {
          const open = yield* SubscriptionRef.make(1)
          const running = yield* served.start(
            "probe",
            optionsIn(folder, [], {
              idle: {
                open: SubscriptionRef.changes(open),
                busy: Stream.make(false),
                after: "200 millis",
                busyAtMost: "1 second",
              },
            }),
          )
          yield* Effect.sleep("500 millis")
          assert.isTrue(alive(running.pid))
          yield* SubscriptionRef.set(open, 0)
          assert.deepStrictEqual((yield* running.ended)._tag, "Idle")
          assert.isTrue(yield* gone(-running.pid))
          assert.deepStrictEqual(linesOf(home, "probe"), [])
        }),
      ),
    20_000,
  )

  it.live(
    "stops the orphans of a Daive that died at once, when it starts again",
    () =>
      Effect.gen(function* () {
        const home = yield* shortFolder
        const folder = yield* shortFolder
        const quiet = yield* shortFolder
        const socket = join(folder, "s.sock")
        // An orphan: started by a server that is gone, still answering on its socket.
        const orphan = spawn(process.execPath, [SERVE, socket, "--child"], {
          detached: true,
          stdio: "ignore",
        })
        // Another server's process, perhaps: its server is gone, its socket answers nothing.
        const stranger = spawn(process.execPath, [SERVE, join(quiet, "s.sock"), "--never-ready"], {
          detached: true,
          stdio: "ignore",
        })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            for (const pid of [orphan.pid, stranger.pid]) {
              try {
                process.kill(-(pid ?? 0), "SIGKILL")
              } catch {}
            }
          }),
        )
        for (let i = 0; i < 100 && !(yield* answers(socket, "/healthz")); i++) {
          yield* Effect.sleep("50 millis")
        }
        const child = Number(readFileSync(`${socket}.child`, "utf8"))
        const deadServer = spawnSync(process.execPath, ["-e", ""]).pid
        mkdirSync(join(home, PLUGINS_DATA_FOLDER, "probe"), { recursive: true })
        writeFileSync(
          join(home, PLUGINS_DATA_FOLDER, "probe", SERVED_FILE),
          JSON.stringify({
            version: 1,
            processes: [
              {
                name: "fixture",
                pid: orphan.pid,
                server: deadServer,
                socket,
                health: "/healthz",
              },
              {
                name: "fixture",
                pid: stranger.pid,
                server: deadServer,
                socket: join(quiet, "s.sock"),
                health: "/healthz",
              },
            ],
          }),
        )

        yield* Layer.build(servedIn(home))
        assert.isTrue(yield* gone(-(orphan.pid ?? 0)))
        assert.isFalse(alive(child))
        // One whose socket answers nothing is never stopped: its id may be another's by now.
        assert.isTrue(alive(stranger.pid ?? 0))
        assert.deepStrictEqual(linesOf(home, "probe"), [])
      }).pipe(Effect.scoped),
    20_000,
  )
})

describe("the idle count", () => {
  const sight = (open: number, busy: boolean) => ({ open, busy })

  it("counts quiet beats, and alone ones whatever is busy; a connection starts again", () => {
    let count = IDLE_START
    count = idleBeat(count, sight(0, false))
    count = idleBeat(count, sight(0, true))
    assert.deepStrictEqual(count, { quiet: 0, alone: 2 })
    count = idleBeat(count, sight(0, false))
    assert.deepStrictEqual(count, { quiet: 1, alone: 3 })
    assert.deepStrictEqual(idleBeat(count, sight(2, false)), IDLE_START)
    assert.isTrue(idleOver({ quiet: 20, alone: 20 }, { quiet: 20, alone: 360 }))
    assert.isTrue(idleOver({ quiet: 0, alone: 360 }, { quiet: 20, alone: 360 }))
    assert.isFalse(idleOver({ quiet: 19, alone: 359 }, { quiet: 20, alone: 360 }))
    assert.strictEqual(beatsIn("10 minutes"), 20)
    assert.strictEqual(beatsIn("3 hours"), 360)
    assert.strictEqual(beatsIn("1 second"), 1)
  })

  const idleOf = (busy: boolean): ServedIdle => ({
    open: Stream.concat(Stream.make(0), Stream.never),
    busy: Stream.concat(Stream.make(busy), Stream.never),
    after: "10 minutes",
    busyAtMost: "3 hours",
  })

  it.effect("stops after 10 minutes with nobody connected and nothing busy", () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(untilIdle(idleOf(false)))
      yield* TestClock.adjust("570 seconds")
      assert.isUndefined(fiber.pollUnsafe())
      yield* TestClock.adjust("30 seconds")
      yield* Fiber.join(fiber)
    }),
  )

  it.effect("keeps a busy one up to 3 hours", () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(untilIdle(idleOf(true)))
      yield* TestClock.adjust("10770 seconds")
      assert.isUndefined(fiber.pollUnsafe())
      yield* TestClock.adjust("30 seconds")
      yield* Fiber.join(fiber)
    }),
  )

  it.effect("counts a beat as one, even after the clock jumped hours", () =>
    Effect.gen(function* () {
      const beats = yield* Queue.unbounded<void>()
      const fiber = yield* Effect.forkChild(untilIdle(idleOf(false), Queue.take(beats)))
      // The machine slept 8 hours between two beats: one beat for it.
      yield* TestClock.adjust("8 hours")
      yield* Queue.offer(beats, undefined)
      yield* TestClock.adjust("1 second")
      assert.isUndefined(fiber.pollUnsafe())
      for (let i = 0; i < 19; i++) yield* Queue.offer(beats, undefined)
      yield* Fiber.join(fiber)
    }),
  )
})
