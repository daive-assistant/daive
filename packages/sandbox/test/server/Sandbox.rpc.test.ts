import { spawnSync } from "node:child_process"
import { request } from "node:http"
import { join } from "node:path"
import type { Duplex } from "node:stream"
import {
  Alarms,
  AppInfo,
  AUTHORED_FOLDER,
  isolatedUserHome,
  Keeper,
  PluginSettingsStore,
  Workspaces,
} from "@daive/core/composition"
import { isTextKey, ME_GRANT, SANDBOX_RPC_PATH, type Text } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  Cause,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Schema,
  Stream,
} from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import {
  HEAVY_MANY_TURNS_TITLE,
  HEAVY_ONE_TURN_TITLE,
  SANDBOX_CLOCK_FILE,
  SANDBOX_FILE,
  SandboxFaults,
  SandboxFile,
  SandboxRpcServer,
  SandboxWorld,
} from "../../src/server/index.ts"
import {
  accessHeaders,
  coreClient,
  HeldSessions,
  SandboxScripted,
  SandboxTestApp,
  type SandboxTestAppOptions,
  sandboxClient,
  TestApp,
  until,
} from "../../src/testing/index.ts"
import {
  AUTHORED_SEED_FILE,
  GREET_CLI,
  KEPT_FILE,
  VISITORS_FILE,
} from "../fixtures/project/plugins/greeter/src/sandbox/index.ts"
import {
  AUTHORED_FILE,
  CLAUDE_DIRECTORY_FILE,
} from "../fixtures/project/plugins/greeter/src/server/index.ts"

/** The project of the sandbox's tests: the plugin `greeter`, and the seed `visited`. */
const PROJECT = join(import.meta.dirname, "..", "fixtures", "project")

/** The sandbox of the test project, in this process, on a port of its own. */
const sandbox = (options: Omit<SandboxTestAppOptions, "project"> = {}) =>
  SandboxTestApp({ project: PROJECT, ...options })

const readSeeded = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* fs.readFileString(join(home, SANDBOX_FILE))
    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(SandboxFile))(text)
  })

/**
 * A folder of the sandbox's user home for a session: a sandbox opens none outside its home
 * (`Confinement`).
 */
const folderInHome = (client: {
  readonly ListSandboxInfo: () => Effect.Effect<{ readonly home: string }, unknown>
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const folder = join((yield* client.ListSandboxInfo()).home, "user-home", "folder")
    yield* fs.makeDirectory(folder, { recursive: true })
    return folder
  })

/** The visitors the cue `greeter/visitor` let in, in the sandbox's user home. */
const visitorsOf = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* Effect.orElseSucceed(
      fs.readFileString(join(isolatedUserHome(home), VISITORS_FILE)),
      () => "",
    )
    return text.split("\n").filter((line) => line !== "")
  })

/**
 * A WebSocket handshake at `path`, as a browser makes it from the page at `origin` (the server's
 * own when absent), with the sandbox's access token unless `withAccess` is false: the open
 * connection once switched (101), or the status it was refused with.
 */
const upgrade = (path: string, origin?: string, withAccess = true) =>
  Effect.gen(function* () {
    const url = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address))
    const access = withAccess ? yield* accessHeaders : {}
    return yield* Effect.callback<
      { readonly status: 101; readonly socket: Duplex } | { readonly status: number }
    >((resume) => {
      const asked = request(`${url}${path}`, {
        headers: {
          connection: "Upgrade",
          upgrade: "websocket",
          origin: origin ?? url,
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
          "sec-websocket-version": "13",
          ...access,
        },
      })
      asked.once("upgrade", (_response, socket) => resume(Effect.succeed({ status: 101, socket })))
      asked.once("response", (response) => {
        response.resume()
        resume(Effect.succeed({ status: response.statusCode ?? 0 }))
      })
      asked.once("error", (error) => resume(Effect.die(error)))
      asked.end()
    })
  })

/** The first thing a new session says once it is sent `text`. */
const firstWords = (
  folder: string,
  text: string,
  spec: { readonly title: string; readonly action?: string },
) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, ...spec })
    const said = sessions.watch(session.id).pipe(
      Stream.map(({ event }) => (event._tag === "AssistantText" ? event.text : null)),
      Stream.filter((one) => one !== null),
      Stream.take(1),
      Stream.runCollect,
    )
    const fiber = yield* Effect.forkChild(said, { startImmediately: true })
    yield* sessions.send(session.id, text)
    const [first] = yield* Fiber.join(fiber).pipe(Effect.timeout("10 seconds"))
    return first
  })

describe("the sandbox", () => {
  it.live(
    "seeds a new home once: the core's repositories, workspace and sessions, then each plugin's seed",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" })

        const startedAt = Date.now()
        const first = yield* Effect.gen(function* () {
          assert.strictEqual((yield* AppInfo).mode, "sandbox")
          // Two weeks of weekdays when Daive ran, written before its clock opened.
          const ran = (yield* (yield* Alarms).presence(14)).filter((span) => span.to < startedAt)
          assert.isAtLeast(ran.length, 8)
          assert.strictEqual(ran[0]?.after, null)
          // One morning after Daive was not running, the others after the machine slept.
          assert.strictEqual(ran.filter((span) => span.after === "off").length, 1)
          for (const name of ["api", "web"]) {
            assert.isTrue(yield* fs.exists(join(home, "repos", name, ".git")))
            assert.isTrue(yield* fs.exists(join(home, "remotes", "team", `${name}.git`, "HEAD")))
          }
          const workspaces = yield* (yield* Workspaces).list
          assert.deepStrictEqual(
            workspaces.map((one) => one.id),
            ["api"],
          )
          const sessions = yield* (yield* HeldSessions).list
          assert.sameMembers(
            sessions.map((one) => one.title),
            ["Look around the API", "Add a version endpoint", "Greet the visitors"],
          )
          // The plugin's session was seeded with a first message: its turn ran.
          const greeted = sessions.find((one) => one.title === "Greet the visitors")
          assert.isTrue(greeted?.started)
          const said = yield* (yield* HeldSessions).watch(greeted?.id ?? "").pipe(
            Stream.map(({ event }) => (event._tag === "AssistantText" ? event.text : null)),
            Stream.filter((one) => one !== null),
            Stream.take(1),
            Stream.runCollect,
            Effect.timeout("10 seconds"),
          )
          assert.deepStrictEqual([...said], ["Hello from the lobby."])
          const isolated = sessions.find((one) => one.title === "Add a version endpoint")
          assert.isTrue(isolated?.worktree?.owned)
          assert.isTrue(yield* fs.exists(isolated?.cwd ?? "/nowhere"))
          // Its worktree was prepared: what git ignores in the main checkout came along, a folder
          // cloned or left out with its reason, never copied in full.
          const cwd = isolated?.cwd ?? "/nowhere"
          assert.strictEqual(
            yield* fs.readFileString(join(cwd, ".env.local")),
            "API_KEY=sandbox-not-a-secret\n",
          )
          const git = yield* (yield* Workspaces).git("api")
          const prepared = git.worktrees.find((one) => one.path === cwd)?.prepared
          assert.strictEqual(prepared?.state, "ready")
          if (prepared?.cloned.includes("node_modules") === true) {
            assert.isTrue(yield* fs.exists(join(cwd, "node_modules", "left-pad", "index.js")))
          } else {
            assert.isFalse(yield* fs.exists(join(cwd, "node_modules")))
            assert.strictEqual(prepared?.skipped[0]?.path, "node_modules")
          }
          // Ports of its own, a sandbox's (5100 to 5199), the first in its DAIVE_PORT.
          assert.strictEqual(prepared?.ports?.count, 5)
          assert.isAtLeast(prepared?.ports?.first ?? 0, 5100)
          assert.isAtMost((prepared?.ports?.first ?? 0) + 4, 5199)
          // The plugin's seed, through the real services.
          assert.strictEqual(
            (yield* (yield* PluginSettingsStore).values("greeter")).greeting,
            "Welcome",
          )
          const vault = yield* (yield* Keeper).state
          assert.deepStrictEqual(
            vault.secrets.map(({ owner, name }) => [owner, name]),
            [["greeter", "apiKey"]],
          )
          assert.notInclude(JSON.stringify(vault), "sandbox-only-key")
          const seeded = yield* readSeeded(home)
          assert.deepStrictEqual(
            [seeded.seed, seeded.profile, seeded.plugins, seeded.project],
            ["ready", "ready", ["greeter"], PROJECT],
          )
          return seeded
        }).pipe(Effect.provide(sandbox({ home, seed: "ready" })), Effect.scoped)

        // The person changed it since: a sandbox started again on the home keeps it as it is.
        yield* fs.writeFileString(join(home, "repos", "api", "NOTES.md"), "mine\n")
        yield* Effect.gen(function* () {
          assert.deepStrictEqual(yield* readSeeded(home), first)
          assert.strictEqual(
            yield* fs.readFileString(join(home, "repos", "api", "NOTES.md")),
            "mine\n",
          )
          assert.strictEqual((yield* (yield* HeldSessions).list).length, 3)
        }).pipe(Effect.provide(sandbox({ home, seed: "empty" })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    // Two sandboxes start one after the other, with git: more than the default 5 s under a full run.
    30_000,
  )

  it.live(
    "seeds heavy: ready, with a long past the app reads as its own, and ready to each plugin",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" })
        const heavy = { resting: 3, entries: 30, turns: 4, runs: 5 }
        yield* Effect.gen(function* () {
          const info = yield* (yield* sandboxClient).ListSandboxInfo()
          assert.deepStrictEqual([info.seed, info.profile], ["heavy", "heavy"])
          const sessions = yield* (yield* HeldSessions).list
          // What ready holds, the plugin's own session among it: its seed was given `ready`.
          for (const title of ["Look around the API", "Greet the visitors"]) {
            assert.isTrue(
              sessions.some((one) => one.title === title),
              title,
            )
          }
          assert.strictEqual(sessions.length, 3 + 2 + heavy.resting)
          const core = yield* coreClient
          for (const [title, turns] of [
            [HEAVY_ONE_TURN_TITLE, 1],
            [HEAVY_MANY_TURNS_TITLE, heavy.turns],
          ] as const) {
            const long = sessions.find((one) => one.title === title)
            assert.strictEqual(long?.status, "idle")
            const entries = yield* core
              .WatchSession({ id: long?.id ?? "" })
              .pipe(Stream.take(heavy.entries), Stream.runCollect, Effect.timeout("10 seconds"))
            assert.strictEqual(entries.length, heavy.entries)
            assert.strictEqual(
              entries.filter(({ event }) => event._tag === "UserMessage").length,
              turns,
            )
            assert.isTrue(entries.every((entry) => entry.rebuilt === true))
          }
          const listed = yield* core.WatchRuns({ limit: 100 }).pipe(Stream.runHead)
          const runs = Option.getOrThrow(listed)
          assert.strictEqual(runs.length, heavy.runs)
          assert.isTrue(runs.every((run) => run.status !== "running"))
        }).pipe(Effect.provide(sandbox({ home, seed: "heavy", heavy })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "seeds a seed of the project: its files before the services read them, then its cues",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" }),
        )
        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          const info = yield* client.ListSandboxInfo()
          assert.deepStrictEqual([info.seed, info.profile], ["visited", "ready"])
          assert.deepStrictEqual(
            info.seeds.map((seed) => seed.name),
            ["empty", "ready", "heavy", "visited"],
          )
          assert.deepStrictEqual(yield* visitorsOf(home), ["Seed"])
          assert.strictEqual(
            yield* fs.readFileString(join(isolatedUserHome(home), "notes.md")),
            `The repositories are in ${home}/repos.\n`,
          )
        }).pipe(Effect.provide(sandbox({ home, seed: "visited" })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live("puts the fake programs of its plugins' entries in its home's bin, run by name", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" }),
      )
      yield* Effect.gen(function* () {
        yield* (yield* sandboxClient).ListSandboxInfo()
        const userHome = isolatedUserHome(home)
        // A child of the sandbox's isolated environment: its bin, the system's folders, its home.
        const ran = spawnSync(GREET_CLI, ["hello", "there"], {
          env: { PATH: `${join(home, "bin")}:/usr/bin:/bin`, HOME: userHome },
          encoding: "utf8",
        })
        assert.strictEqual(ran.status, 0, ran.stderr)
        assert.strictEqual(
          yield* fs.readFileString(join(userHome, "greet-calls.jsonl")),
          `${JSON.stringify(["hello", "there"])}\n`,
        )
      }).pipe(Effect.provide(sandbox({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("gives a plugin Claude Code's folder under its own home, never the person's", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" }),
      )
      yield* Effect.gen(function* () {
        yield* (yield* sandboxClient).ListSandboxInfo()
        assert.strictEqual(
          yield* fs.readFileString(join(home, "data", "greeter", CLAUDE_DIRECTORY_FILE)),
          join(isolatedUserHome(home), ".claude"),
        )
      }).pipe(Effect.provide(sandbox({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("lets a cue happen, and says what it does not know or cannot do", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const client = yield* sandboxClient
        const info = yield* client.ListSandboxInfo()
        assert.deepStrictEqual([info.seed, info.profile, info.pace], ["empty", "empty", 0])
        assert.isFalse(info.restartable)

        const cues = yield* client.ListCues()
        assert.deepStrictEqual(
          cues.map((cue) => [cue.id, cue.takesArgs]),
          [
            ["greeter/visitor", true],
            ["greeter/keep", true],
            ["greeter/broken", false],
            ["core/clock", true],
          ],
        )
        // Its form, from its schema, and the pages it concerns.
        assert.deepStrictEqual(cues[0]?.args, [{ name: "name", required: false, kind: "string" }])
        assert.deepStrictEqual(cues[0]?.routes, ["/*"])
        assert.deepStrictEqual(cues[0]?.description, { literal: "A visitor comes in" })

        const home = info.home
        yield* client.Happen({ cue: "visitor", args: { name: "Grace" } })
        yield* client.Happen({ cue: "greeter/visitor" })
        assert.deepStrictEqual(yield* visitorsOf(home), ["Grace", "Ada"])

        const unknown = yield* Effect.flip(client.Happen({ cue: "nobody" }))
        assert.deepStrictEqual(unknown.message as unknown, {
          key: "core.sandbox.unknownCue",
          params: { cue: "nobody" },
        })
        const badArgs = yield* Effect.flip(client.Happen({ cue: "visitor", args: { name: 42 } }))
        assert.strictEqual(
          (badArgs.message as { readonly key?: string }).key,
          "core.sandbox.badArgs",
        )
        const failed = yield* Effect.flip(client.Happen({ cue: "greeter/broken" }))
        assert.strictEqual(
          (failed.message as { readonly key?: string }).key,
          "core.sandbox.cueFailed",
        )
      }).pipe(Effect.provide(sandbox()), Effect.scoped)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("gives a cue the folders of its plugin, the very paths its seed was given", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* Effect.gen(function* () {
        const client = yield* sandboxClient
        const { home } = yield* client.ListSandboxInfo()
        yield* client.Happen({ cue: "greeter/keep", args: { text: "pulled" } })
        const authored = join(home, AUTHORED_FOLDER, "greeter")
        assert.strictEqual(yield* fs.readFileString(join(authored, KEPT_FILE)), "authored:pulled")
        // Beside what its seed wrote there.
        assert.include(yield* fs.readDirectory(authored), AUTHORED_SEED_FILE)
        assert.strictEqual(
          yield* fs.readFileString(join(home, "data", "greeter", KEPT_FILE)),
          "data:pulled",
        )
        // A cue that takes its arguments alone keeps working.
        yield* client.Happen({ cue: "visitor", args: { name: "Grace" } })
        assert.deepStrictEqual(yield* visitorsOf(home), ["Grace"])
      }).pipe(Effect.provide(sandbox()), Effect.scoped)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live(
    "moves its clock on with the cue core/clock: what is recorded after is dated later, and stays so",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-clock-" })
        const HOURS_3 = 3 * 60 * 60 * 1_000
        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          const core = yield* coreClient
          const cue = (yield* client.ListCues()).find((one) => one.id === "core/clock")
          assert.deepStrictEqual(cue?.args, [{ name: "by", required: true, kind: "string" }])
          const before = Date.now()
          yield* client.Happen({ cue: "clock", args: { by: "3 hours" } })
          // The clock looked from the RPC: it saw three hours go by, as a machine that slept.
          const view = yield* until(
            core.WatchEvents({ filter: { names: ["core.clock.slept"] } }),
            (one) => one.events.length > 0,
          )
          const slept = view.events[0]
          assert.isAtLeast(slept?.at ?? 0, before + HOURS_3)
          assert.isBelow(slept?.at ?? 0, Date.now() + HOURS_3 + 1_000)
          // What an RPC reads as now moved too.
          const beat = yield* core.WatchHeartbeat().pipe(Stream.runHead)
          assert.isAtLeast(Option.getOrThrow(beat).at, before + HOURS_3)
          const badArgs = yield* Effect.flip(client.Happen({ cue: "clock", args: { by: "soon" } }))
          assert.strictEqual(
            (badArgs.message as { readonly key?: string }).key,
            "core.sandbox.badArgs",
          )
        }).pipe(Effect.provide(sandbox({ home })), Effect.scoped)

        const kept = JSON.parse(yield* fs.readFileString(join(home, SANDBOX_CLOCK_FILE)))
        assert.deepStrictEqual(kept, { version: 1, offsetMs: HOURS_3 })
        // Started again on the same home, its time does not go back.
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const beat = yield* core.WatchHeartbeat().pipe(Stream.runHead)
          assert.isAtLeast(Option.getOrThrow(beat).at, Date.now() + HOURS_3 - 1_000)
        }).pipe(Effect.provide(sandbox({ home })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live("releases a scripted session that waits for a cue, a plugin's or its own", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const client = yield* sandboxClient
        const folder = yield* folderInHome(client)
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted
        const finished = (id: string) =>
          sessions.watch(id).pipe(
            Stream.filter(({ event }) => event._tag === "TurnFinished"),
            Stream.take(1),
            Stream.runCollect,
            Effect.timeout("10 seconds"),
          )
        const waits = (cue: string) =>
          Effect.gen(function* () {
            while (!hub.waitedFor.includes(cue)) yield* Effect.sleep("5 millis")
          }).pipe(Effect.timeout("10 seconds"))

        // `hang` waits for the cue of the same name, which no plugin has.
        const hanging = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Waits" })
        yield* sessions.send(hanging.id, "hang")
        yield* waits("hang")
        yield* client.Happen({ cue: "hang" })
        assert.strictEqual((yield* finished(hanging.id)).length, 1)

        // A plugin's cue runs, then releases what waits for its name.
        const after = yield* sessions.create({
          grant: ME_GRANT,
          cwd: folder,
          title: "After a visit",
        })
        yield* sessions.send(after.id, "after visitor welcome")
        yield* waits("visitor")
        yield* client.Happen({ cue: "greeter/visitor", args: { name: "Lin" } })
        assert.strictEqual((yield* finished(after.id)).length, 1)
      }).pipe(Effect.provide(sandbox()), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("never lists, adds nor places a folder outside its home, nor writes outside it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" }),
      )
      const elsewhere = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "daive-elsewhere-" }),
      )
      /** Every path under the project, and the size of each file: what a write would change. */
      const projectTree = Effect.gen(function* () {
        const paths = (yield* fs.readDirectory(PROJECT, { recursive: true })).toSorted()
        return yield* Effect.forEach(paths, (path) =>
          Effect.map(fs.stat(join(PROJECT, path)), (info) => `${path} ${info.size}`),
        )
      })
      const before = yield* projectTree
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        const keyOf = (error: { readonly _tag: string; readonly message: unknown }) =>
          error._tag === "Refused" && isTextKey(error.message as Text)
            ? (error.message as { readonly key: string }).key
            : null
        const start = yield* client.ListFolders({ path: null })
        assert.strictEqual(start.path, isolatedUserHome(home))
        assert.strictEqual(start.parent, home)
        assert.isNull((yield* client.ListFolders({ path: home })).parent)
        for (const path of ["/", elsewhere, `${home}/..`]) {
          const error = yield* Effect.flip(client.ListFolders({ path }))
          assert.strictEqual(keyOf(error), "core.platform.outsideSandbox", path)
        }
        const added = yield* Effect.flip(client.AddWorkspace({ path: elsewhere }))
        assert.strictEqual(keyOf(added), "core.platform.outsideSandbox")

        yield* fs.makeDirectory(`${isolatedUserHome(home)}/notes`)
        const notes = yield* client.AddWorkspace({ path: `${isolatedUserHome(home)}/notes` })
        const root = yield* Effect.flip(
          client.UpdateWorkspace({
            id: notes.id,
            worktrees: { root: "../../../..", branch: "{name}" },
          }),
        )
        assert.strictEqual(keyOf(root), "core.platform.outsideSandbox")

        // What the person writes with a plugin goes under the sandbox's home, never in the
        // project: what its server wrote at load, and what its seed wrote.
        const authored = join(home, AUTHORED_FOLDER, "greeter")
        assert.deepStrictEqual((yield* fs.readDirectory(authored)).toSorted(), [
          AUTHORED_FILE,
          AUTHORED_SEED_FILE,
        ])
      }).pipe(Effect.provide(sandbox({ home })), Effect.scoped)
      assert.deepStrictEqual(yield* projectTree, before)
      assert.isFalse(yield* fs.exists(join(PROJECT, "greeter")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("is served only in a sandbox, and only to its own pages", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const url = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address))
        const access = yield* accessHeaders
        const status = (path: string) =>
          Effect.promise(() =>
            fetch(`${url}${path}`, { headers: { origin: url, ...access } }).then(
              (response) => response.status,
            ),
          )
        // The core's WebSocket route answers a plain GET with 400; the sandbox's is not there.
        assert.strictEqual(yield* status("/rpc"), 400)
        assert.strictEqual(yield* status(SANDBOX_RPC_PATH), 404)
      }).pipe(Effect.provide(TestApp()), Effect.scoped)

      yield* Effect.gen(function* () {
        const own = yield* upgrade(SANDBOX_RPC_PATH)
        assert.strictEqual(own.status, 101)
        // Left open, the server would wait for it as it stops.
        if ("socket" in own) own.socket.destroy()
        // Its own page without the run's access token: refused too.
        assert.strictEqual((yield* upgrade(SANDBOX_RPC_PATH, undefined, false)).status, 401)
        // Another site's page, or a page of the right host on another port: `LocalOnly` refuses.
        assert.strictEqual((yield* upgrade(SANDBOX_RPC_PATH, "http://example.test")).status, 403)
        assert.strictEqual((yield* upgrade(SANDBOX_RPC_PATH, "http://localhost:1")).status, 403)
      }).pipe(Effect.provide(sandbox()), Effect.scoped)

      const production = yield* Layer.build(
        SandboxRpcServer.pipe(
          Layer.provide(
            Layer.succeed(
              AppInfo,
              AppInfo.of({
                mode: "production",
                version: "0",
                project: { name: "nowhere", root: "/nowhere" },
                home: "/nowhere",
                port: null,
                startedAt: 0,
              }),
            ),
          ),
          Layer.provide(HttpRouter.layer),
          Layer.provide(Layer.succeed(SandboxWorld, {} as never)),
          Layer.provide(Layer.succeed(SandboxFaults, {} as never)),
        ),
      ).pipe(Effect.scoped, Effect.exit)
      assert.isTrue(
        Exit.isFailure(production) &&
          Cause.pretty(production.cause).includes("not served in production mode"),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live(
    "cuts the web's sockets for a while, then lets them connect again",
    () =>
      Effect.gen(function* () {
        const open = yield* upgrade("/rpc")
        assert.strictEqual(open.status, 101)
        const closed = yield* Deferred.make<void>()
        if ("socket" in open)
          open.socket.once("close", () => Deferred.doneUnsafe(closed, Exit.void))
        yield* Effect.scoped(
          Effect.flatMap(sandboxClient, (client) =>
            client.SetFault({ fault: { _tag: "Socket", seconds: 1 } }),
          ),
        )
        // The open socket is dropped; a new one is refused until the cut is over.
        yield* Deferred.await(closed).pipe(Effect.timeout("5 seconds"))
        assert.strictEqual((yield* upgrade(SANDBOX_RPC_PATH)).status, 503)
        let again = yield* upgrade("/rpc")
        while (again.status !== 101) {
          yield* Effect.sleep("100 millis")
          again = yield* upgrade("/rpc")
        }
        if ("socket" in again) again.socket.destroy()
        const faults = yield* Effect.scoped(
          Effect.flatMap(sandboxClient, (client) => client.ListFaults()),
        )
        assert.deepStrictEqual(faults, [])
      }).pipe(Effect.provide(sandbox()), Effect.scoped, Effect.provide(NodeServices.layer)),
    15_000,
  )

  it.live(
    "has every turn fail or pause on the quota while the fault holds, and follows the faults",
    () =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          const folder = yield* folderInHome(client)
          const sessions = yield* HeldSessions
          const session = yield* sessions.create({ grant: ME_GRANT, cwd: folder, title: "Faults" })
          const errors = sessions.watch(session.id).pipe(
            Stream.map(({ event }) => (event._tag === "TurnFinished" ? event : null)),
            Stream.filter((event) => event !== null),
            Stream.map((event) => event.error),
          )
          const turn = (text: string, index: number) =>
            Effect.gen(function* () {
              yield* sessions.send(session.id, text)
              const ended = yield* errors.pipe(Stream.take(index + 1), Stream.runCollect)
              return ended[index] ?? null
            })

          assert.deepStrictEqual(yield* client.ListFaults(), [])
          yield* client.SetFault({ fault: { _tag: "Turn", outcome: "fail" } })
          assert.include(yield* turn("hello", 0), "API Error")
          yield* client.SetFault({ fault: { _tag: "Turn", outcome: "quota" } })
          assert.deepStrictEqual(yield* client.ListFaults(), [{ _tag: "Turn", outcome: "quota" }])
          const [watched] = yield* client.WatchFaults().pipe(Stream.take(1), Stream.runCollect)
          assert.deepStrictEqual(watched, [{ _tag: "Turn", outcome: "quota" }])
          // Hit the quota, the turn does not fail: it waits for the reset, paused.
          yield* sessions.send(session.id, "again")
          const [paused] = yield* sessions.changes.pipe(
            Stream.map((all) => all.find((one) => one.id === session.id)),
            Stream.filter((one) => one !== undefined && (one.pause ?? null) !== null),
            Stream.take(1),
            Stream.runCollect,
          )
          assert.strictEqual(paused?.status, "running")
          assert.strictEqual(paused?.pause?.window, "session")
          assert.isAbove(paused?.pause?.until ?? 0, Date.now())
          // Stopped, and the fault removed: the next message goes through.
          yield* sessions.interrupt(session.id)
          yield* client.ClearFault({ fault: { _tag: "Turn" } })
          assert.isNull(yield* turn("and now", 2))
        }).pipe(Effect.provide(sandbox()), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("sets the pace live, and starts again on a seed only when its launcher can", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const client = yield* sandboxClient
        yield* client.SetPace({ pace: 250 })
        assert.strictEqual((yield* client.ListSandboxInfo()).pace, 250)
        assert.strictEqual((yield* SandboxScripted).pace, 250)
        const refused = yield* Effect.flip(client.RestartSandbox({ seed: "ready" }))
        assert.deepStrictEqual(refused.message as unknown, { key: "core.sandbox.notRestartable" })
      }).pipe(Effect.provide(sandbox()), Effect.scoped)

      const asked = yield* Deferred.make<string>()
      yield* Effect.gen(function* () {
        const client = yield* sandboxClient
        assert.isTrue((yield* client.ListSandboxInfo()).restartable)
        const unknown = yield* Effect.flip(client.RestartSandbox({ seed: "nowhere" }))
        assert.deepStrictEqual(unknown.message as unknown, {
          key: "core.sandbox.unknownSeed",
          params: { seed: "nowhere" },
        })
        yield* client.RestartSandbox({ seed: "visited" })
        assert.strictEqual(
          yield* Deferred.await(asked).pipe(Effect.timeout("5 seconds")),
          "visited",
        )
      }).pipe(
        Effect.provide(sandbox({ restart: (seed) => Deferred.succeed(asked, seed) })),
        Effect.scoped,
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live(
    "has the next session play the conversation asked, once, for any session or one action",
    () =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          const folder = yield* folderInHome(client)
          const refused = yield* Effect.flip(client.PlayConversation({ conversation: "nothing" }))
          assert.deepStrictEqual(refused.message as unknown, {
            key: "core.sandbox.unknownConversation",
            params: { conversation: "nothing" },
          })

          // A plugin's conversation, for the next session.
          yield* client.PlayConversation({ conversation: "greets" })
          assert.strictEqual(
            yield* firstWords(folder, "Hi", { title: "Bound" }),
            "Hello from the lobby.",
          )
          // Taken by the first: the next session plays as it would have.
          assert.strictEqual(yield* firstWords(folder, "hello", { title: "Free" }), "echo: hello")

          // The core's, for the next session of one action only.
          yield* client.PlayConversation({
            conversation: "asks-permission",
            action: "agent:review-security",
          })
          assert.strictEqual(
            yield* firstWords(folder, "hi", { title: "Other", action: "agent:review-tests" }),
            "echo: hi",
          )
          assert.strictEqual(
            yield* firstWords(folder, "Check the code", {
              title: "Review",
              action: "agent:review-security",
            }),
            "I run the linter before proposing anything.",
          )
          assert.strictEqual(
            yield* firstWords(folder, "again", { title: "Again", action: "agent:review-security" }),
            "echo: again",
          )
        }).pipe(Effect.provide(sandbox()), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
