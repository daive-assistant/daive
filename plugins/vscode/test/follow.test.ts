import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  HeldSessions,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { ME_GRANT } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { liveEditsOf, pendingAfter } from "../src/runtime/follow.ts"
import type { WireEdit } from "../src/runtime/wire.ts"
import { REPO, TEST_FILE, WEBHOOKS_FILE } from "../src/sandbox/index.ts"
import { VsCode } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))

/** The folder of the sandbox's home that is the `HOME` of its processes. */
const USER_HOME = "user-home"
const HOST_LOG = "extension-host.jsonl"
const HOST_COMMANDS = "extension-host-commands.jsonl"

const edit = (file: string, toolUse: string, at: number, part = 0): WireEdit => ({
  session: "s1",
  toolUse,
  part,
  seq: at,
  turn: 1,
  at,
  file,
  tool: "Edit",
  before: "a",
  after: "b",
  everywhere: false,
  created: false,
  why: { text: "Because.", said: "claude" },
})

describe("what is followed", () => {
  it("is what is new and came after the window was welcomed, never what Daive replays", () => {
    const known = [{ edit: edit("/r/a.ts", "t1", 100) }]
    const incoming = [
      edit("/r/a.ts", "t1", 100),
      edit("/r/a.ts", "t0", 50),
      edit("/r/a.ts", "t2", 200),
      edit("/r/b.ts", "t3", 300),
      edit("/r/b.ts", "t3", 300, 1),
    ]
    assert.deepStrictEqual(
      liveEditsOf(known, incoming, 150).map(({ toolUse, part }) => [toolUse, part]),
      [
        ["t2", 0],
        ["t3", 0],
        ["t3", 1],
      ],
    )
    assert.deepStrictEqual(liveEditsOf([], incoming, 1_000), [])
  })

  it("keeps the latest edit of a file that has not started, and the order of the files", () => {
    const first = edit("/r/a.ts", "t1", 1)
    const other = edit("/r/b.ts", "t2", 2)
    const again = edit("/r/a.ts", "t3", 3)
    assert.deepStrictEqual(pendingAfter([first, other], [again]), [other, again])
    assert.deepStrictEqual(pendingAfter([], [first, other]), [first, other])
  })
})

/** What the fake extension host did, one event a line. */
const hostEvents = (userHome: string): ReadonlyArray<Record<string, unknown>> => {
  const file = join(userHome, HOST_LOG)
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

/** The status bar items as they are now: the last thing said of each, the visible ones. */
const itemsOf = (userHome: string): ReadonlyArray<string> => {
  const last = new Map<unknown, Record<string, unknown>>()
  for (const event of hostEvents(userHome)) {
    if (event.event === "statusItem") last.set(event.id, event)
  }
  return [...last.values()].filter((one) => one.visible === true).map((one) => String(one.text))
}

/** Opens the frame's WebSocket through the door, as the page does; open until the scope closes. */
const openWebSocket = (port: number, path: string) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly close: () => void }>((resume) => {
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
      asked.on("upgrade", (_answer, socket) =>
        resume(Effect.succeed({ close: () => socket.destroy() })),
      )
      asked.on("error", (error) => resume(Effect.die(error)))
      asked.end()
    }),
    (open) => Effect.sync(open.close),
  )

/** Waits until the scripted conversation reaches the cue `name`. */
const reached = (name: string) =>
  Effect.gen(function* () {
    const hub = yield* SandboxScripted
    while (!hub.waitedFor.includes(name)) yield* Effect.sleep("5 millis")
  }).pipe(Effect.timeout("10 seconds"))

describe("Follow Claude, in the fake extension host", () => {
  it.live(
    "beside the conversation: follows two files, stops at my key, follows again, leaves unsaved text alone",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()
        const userHome = join(home, USER_HOME)
        const folder = join(home, "repos", REPO)
        const webhooks = join(folder, WEBHOOKS_FILE)
        const test = join(folder, TEST_FILE)
        const ask = (asked: Readonly<Record<string, unknown>>) =>
          appendFileSync(join(userHome, HOST_COMMANDS), `${JSON.stringify(asked)}\n`)
        const shownOf = () => hostEvents(userHome).filter((event) => event.event === "shown")
        const lineOf = (file: string, text: string) =>
          readFileSync(file, "utf8")
            .split("\n")
            .findIndex((line) => line.includes(text)) + 1

        // The window is beside the conversation: its extension is told so.
        yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
        const opened = yield* client.OpenEditor({ folder, at: null, where: "beside" })
        const frame = opened.frame
        if (frame === null) return assert.fail("no frame")
        yield* openWebSocket(frame.port, frame.path)
        yield* until(client.WatchEditors(), (state) => state.windows.some((one) => one.beside))
        yield* eventually(() => itemsOf(userHome).find((text) => text.includes("Following Claude")))

        yield* sandbox.PlayConversation({ conversation: "follows-claude" })
        const session = yield* sessions.create({
          cwd: folder,
          title: "Raise the retries",
          grant: ME_GRANT,
        })
        yield* sessions.send(session.id, "Raise the retries, and test the clock.")
        yield* reached("edit-while-paused")

        // Two files, each shown on its lines without taking the focus.
        const retries = lineOf(webhooks, "export const RETRIES = 5")
        const onWebhooks = yield* eventually(() =>
          shownOf().find((event) => event.file === webhooks),
        )
        assert.deepStrictEqual(
          [onWebhooks.from, onWebhooks.to, onWebhooks.focus],
          [retries, retries, false],
        )
        const onTest = yield* eventually(() => shownOf().find((event) => event.file === test))
        assert.deepStrictEqual(
          [onTest.from, onTest.to, onTest.focus],
          [lineOf(test, "import { clock"), lineOf(test, "import { clock"), false],
        )

        // A key of mine: it stops, and says how to follow again.
        ask({ touch: true })
        yield* eventually(() => itemsOf(userHome).find((text) => text.includes("Follow Claude")))
        assert.isUndefined(itemsOf(userHome).find((text) => text.includes("Following Claude")))
        const shown = shownOf().length
        const changed = () =>
          hostEvents(userHome).filter(
            (event) => event.event === "changed" && event.file === webhooks,
          ).length
        const reads = changed()
        yield* sandbox.Happen({ cue: "edit-while-paused" })
        yield* reached("edit-after-resume")
        yield* eventually(() => (changed() > reads ? true : undefined))
        yield* Effect.sleep("800 millis")
        assert.strictEqual(shownOf().length, shown)

        // A click on `Follow Claude`: the next edit is followed.
        ask({ click: "Follow Claude" })
        yield* eventually(() => itemsOf(userHome).find((text) => text.includes("Following Claude")))
        yield* sandbox.Happen({ cue: "edit-after-resume" })
        yield* reached("edit-while-unsaved")
        const second = lineOf(test, 'types: ["paid"]')
        const again = yield* eventually(() =>
          shownOf()
            .slice(shown)
            .find((event) => event.file === test),
        )
        assert.deepStrictEqual([again.from, again.to, again.focus], [second, second, false])

        // Text of mine not saved in a file: Claude's edit does not touch it, the bar says so.
        ask({ dirty: webhooks })
        yield* eventually(() =>
          hostEvents(userHome).find(
            (event) => event.event === "dirtied" && event.file === webhooks,
          ),
        )
        const before = shownOf().length
        yield* sandbox.Happen({ cue: "edit-while-unsaved" })
        const notice = yield* eventually(() =>
          itemsOf(userHome).find((text) =>
            text.includes("Claude changed webhooks.ts while you were editing it"),
          ),
        )
        assert.include(notice, "Compare")
        yield* Effect.sleep("800 millis")
        assert.strictEqual(shownOf().length, before)
        assert.isTrue(shownOf().every((event) => event.focus === false))

        // `Compare`: VS Code's comparison with the disk.
        ask({ click: "while you were editing" })
        yield* eventually(() =>
          hostEvents(userHome).find(
            (event) => event.event === "compare" && event.file === webhooks,
          ),
        )
        yield* eventually(() =>
          itemsOf(userHome).some((text) => text.includes("while you were editing"))
            ? undefined
            : true,
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )

  it.live("in my own window: nothing follows, and there is no button", () =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      const sessions = yield* HeldSessions
      const client = yield* pluginClient(VsCode)
      const { home } = yield* sandbox.ListSandboxInfo()
      const userHome = join(home, USER_HOME)
      const folder = join(home, "repos", REPO)
      const shownOf = () => hostEvents(userHome).filter((event) => event.event === "shown")

      yield* client.AddCompanion()
      yield* until(client.WatchEditors(), (state) => state.mine?.companion === "current")
      yield* sandbox.PlayConversation({ conversation: "follows-claude" })
      const session = yield* sessions.create({
        cwd: folder,
        title: "Raise the retries",
        grant: ME_GRANT,
      })
      yield* client.OpenEditor({
        folder,
        at: {
          file: WEBHOOKS_FILE,
          line: 3,
          column: null,
          endLine: null,
          find: null,
          diffWith: null,
          toolUse: null,
        },
        where: "window",
      })
      yield* until(
        client.WatchEditors(),
        (state) => state.windows[0]?.sessions.includes(session.id) === true,
      )
      yield* sessions.send(session.id, "Raise the retries, and test the clock.")
      yield* reached("edit-while-paused")
      yield* Effect.sleep("800 millis")
      assert.deepStrictEqual(
        shownOf().map((event) => event.file),
        [join(folder, WEBHOOKS_FILE)],
      )
      assert.deepStrictEqual(
        hostEvents(userHome).filter((event) => event.event === "statusItem"),
        [],
      )
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
