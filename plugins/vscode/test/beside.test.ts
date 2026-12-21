import { existsSync, readFileSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  accessHeaders,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CODE_SERVER_LOG, REPO } from "../src/sandbox/index.ts"
import { VsCode } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))

/** The folder of the sandbox's home that is the `HOME` of its processes. */
const USER_HOME = "user-home"

/** What the fake code-server wrote, one event a line. */
const serverEvents = (home: string): ReadonlyArray<Record<string, unknown>> => {
  const file = join(home, USER_HOME, CODE_SERVER_LOG)
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

/** The first value `look` gives that is not `undefined`, looked at every 50 ms, 20 s at most. */
const eventually = <A>(look: () => A | undefined) =>
  Effect.gen(function* () {
    while (true) {
      const found = look()
      if (found !== undefined) return found
      yield* Effect.sleep("50 millis")
    }
  }).pipe(Effect.timeout("20 seconds"))

/** Whether the process `pid` runs. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A `GET` of the frame's address, as the page's browser asks it: its status and its body. */
const get = (port: number, path: string, headers: Readonly<Record<string, string>> = {}) =>
  Effect.callback<{ readonly status: number; readonly body: string }>((resume) => {
    const asked = request({ host: "127.0.0.1", port, path, method: "GET", headers }, (answer) => {
      let body = ""
      answer.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8")
      })
      answer.on("end", () => resume(Effect.succeed({ status: answer.statusCode ?? 0, body })))
    })
    asked.on("error", (error) => resume(Effect.die(error)))
    asked.end()
  })

/**
 * Opens the frame's WebSocket through the door, as the page does (its `Origin`); open until the
 * scope closes.
 */
const openWebSocket = (port: number, path: string) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly status: number; readonly close: () => void }>((resume) => {
      const asked = request({
        host: "127.0.0.1",
        port,
        path,
        headers: {
          connection: "Upgrade",
          upgrade: "websocket",
          origin: `http://127.0.0.1:${port}`,
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      })
      asked.on("upgrade", (answer, socket) =>
        resume(Effect.succeed({ status: answer.statusCode ?? 0, close: () => socket.destroy() })),
      )
      asked.on("response", (answer) =>
        resume(Effect.succeed({ status: answer.statusCode ?? 0, close: () => answer.destroy() })),
      )
      asked.on("error", (error) => resume(Effect.die(error)))
      asked.end()
    }),
    (open) => Effect.sync(open.close),
  )

describe("VS Code beside the conversation, in the sandbox", () => {
  it.live("the journey: opened behind the door, framed, crashed, opened again, stopped", () =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      const client = yield* pluginClient(VsCode)
      const { home } = yield* sandbox.ListSandboxInfo()
      const folder = join(home, "repos", REPO)
      const token = (yield* accessHeaders).authorization.replace(/^Bearer /, "")

      // code-server is found (the fake, on the sandbox's own `PATH`): `auto` opens beside.
      const found = yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
      assert.strictEqual(found.where, "beside")

      const opened = yield* client.OpenEditor({ folder, at: null, where: "beside" })
      const frame = opened.frame
      if (frame === null) return assert.fail("no frame")
      assert.match(frame.path, /^\/[A-Za-z0-9_-]{43}\/\?folder=/)
      assert.include(frame.path, encodeURIComponent(folder))
      assert.notInclude(frame.path, token)
      const ready = yield* until(client.WatchEditors(), (state) => state.beside._tag === "Ready")
      const run = ready.beside._tag === "Ready" ? ready.beside.run : ""

      // Through the door: the page, then its WebSocket, which starts the window's extension.
      const page = yield* get(frame.port, frame.path)
      assert.strictEqual(page.status, 200)
      assert.include(page.body, "Fake code-server")
      // Without the secret, nothing; from another name than this machine's, refused.
      assert.strictEqual((yield* get(frame.port, "/healthz")).status, 404)
      assert.strictEqual(
        (yield* get(frame.port, frame.path, { host: `evil.test:${frame.port}` })).status,
        403,
      )
      const socket = yield* openWebSocket(frame.port, frame.path)
      assert.strictEqual(socket.status, 101)
      const beside = yield* until(client.WatchEditors(), (state) =>
        state.windows.some((window) => window.beside),
      )
      assert.isTrue(beside.windows.find((window) => window.beside)?.current)

      // The fake code-server's environment: where the rendezvous is, that it is beside, no token.
      const started = yield* eventually(() =>
        serverEvents(home).find((event) => event.event === "started"),
      )
      const env = started.env as Readonly<Record<string, string>>
      assert.strictEqual(env.DAIVE_COMPANION_BESIDE, "1")
      assert.strictEqual(env.DAIVE_COMPANION_DIR, found.rendezvous)
      assert.notInclude(JSON.stringify(env), token)
      const firstPid = Number(started.pid)
      assert.isTrue(alive(firstPid))

      // It crashes while I look: stopped, and opening it again starts a new one.
      yield* sandbox.Happen({ cue: "editor-crashes" })
      const stopped = yield* until(
        client.WatchEditors(),
        (state) => state.beside._tag === "Stopped",
      )
      assert.deepStrictEqual(stopped.beside._tag === "Stopped" ? stopped.beside.idle : null, false)
      const again = yield* client.OpenEditor({ folder, at: null, where: "beside" })
      assert.strictEqual(again.frame?.port, frame.port)
      assert.notStrictEqual(again.frame?.path, frame.path)
      const second = yield* until(
        client.WatchEditors(),
        (state) => state.beside._tag === "Ready" && state.beside.run !== run,
      )
      assert.strictEqual(second.beside._tag, "Ready")

      // My stop: its whole group goes.
      const restarted = yield* eventually(() =>
        serverEvents(home)
          .filter((event) => event.event === "started")
          .find((event) => Number(event.pid) !== firstPid),
      )
      yield* client.StopBeside()
      yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
      yield* eventually(() => (alive(Number(restarted.pid)) ? undefined : true))
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
