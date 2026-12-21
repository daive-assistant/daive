import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs"
import { createConnection } from "node:net"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  accessHeaders,
  HeldSessions,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { ME_GRANT } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Option, Ref, Stream } from "effect"
import { CODE_CALLS, REPO, WEBHOOKS_FILE } from "../src/sandbox/index.ts"
import { type EditorAsk, VsCode } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))

/** The folder of the sandbox's home that is the `HOME` of its processes, where `code` writes. */
const USER_HOME = "user-home"

/**
 * What the card of an edit gives a side to find it by, as the core's `findOf` (web) computes it:
 * the edit's `new_string`, and how many of its first lines are those of its `old_string`.
 */
const findOf = (input: { readonly old_string: string; readonly new_string: string }) => {
  const written = input.new_string.split(/\r?\n/)
  const before = input.old_string === "" ? [] : input.old_string.split(/\r?\n/)
  let offset = 0
  while (
    offset < written.length - 1 &&
    offset < before.length &&
    written[offset] === before[offset]
  )
    offset++
  return { text: input.new_string, offset }
}

/** The calls the fake `code` took, each its arguments. */
const callsOf = (home: string): ReadonlyArray<ReadonlyArray<string>> => {
  const file = join(home, USER_HOME, CODE_CALLS)
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as ReadonlyArray<string>)
}

/** What the fake extension host did, one event a line, in the sandbox's user home. */
const HOST_LOG = "extension-host.jsonl"
/** What a test asks of the fake extension host. */
const HOST_COMMANDS = "extension-host-commands.jsonl"

/** The events the fake extension host wrote. */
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

/** Whether the process `pid` runs. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The lines a raw connection to the companion socket reads after it sends `hello`. */
const exchange = (socketPath: string, hello: unknown) =>
  Effect.callback<ReadonlyArray<string>>((resume) => {
    const socket = createConnection(socketPath)
    let read = ""
    const done = () => resume(Effect.succeed(read.split("\n").filter((line) => line !== "")))
    socket.on("connect", () => socket.write(`${JSON.stringify(hello)}\n`))
    socket.on("data", (chunk: Buffer) => {
      read += chunk.toString("utf8")
      if (read.includes("\n")) socket.end()
    })
    socket.on("close", done)
    socket.on("error", done)
  }).pipe(Effect.timeout("5 seconds"))

describe("the sandbox of the VS Code example", () => {
  it.live("Ma fenêtre: the first edit opens in my window at line 41", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()

        // The fake `code` is the editor found, on the sandbox's own `PATH`; the fake code-server
        // too, so that `auto` opens beside the conversation, and my window is asked for by name.
        const editors = yield* until(
          client.WatchEditors(),
          (state) => state.mine !== null && state.beside._tag === "Stopped",
        )
        assert.deepStrictEqual(
          [editors.mine?.program, editors.mine?.version, editors.where],
          ["code", "1.151.0", "beside"],
        )

        const folder = join(home, "repos", REPO)
        assert.ok(existsSync(join(folder, WEBHOOKS_FILE)))
        yield* sandbox.PlayConversation({ conversation: "signs-webhooks" })
        const session = yield* sessions.create({
          cwd: folder,
          title: "Sign the outgoing webhooks",
          grant: ME_GRANT,
        })
        yield* sessions.send(session.id, "Sign the webhooks, and check the receivers.")
        yield* Effect.gen(function* () {
          while (!hub.waitedFor.includes("go-on")) yield* Effect.sleep("5 millis")
        }).pipe(Effect.timeout("10 seconds"))

        // The card of the first edit of `src/webhooks.ts`, as the conversation holds it.
        const first = yield* sessions.watch(session.id).pipe(
          Stream.map(({ event }) => event),
          Stream.filter((event) => event._tag === "ToolUse" && event.tool === "Edit"),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
          Effect.timeout("10 seconds"),
        )
        assert.strictEqual(first._tag, "ToolUse")
        if (first._tag !== "ToolUse") return
        const input = first.input as {
          readonly file_path: string
          readonly old_string: string
          readonly new_string: string
        }
        assert.strictEqual(input.file_path, WEBHOOKS_FILE)

        yield* client.OpenEditor({
          folder,
          at: {
            file: input.file_path,
            line: null,
            column: null,
            endLine: null,
            find: findOf(input),
            diffWith: null,
            toolUse: first.id,
          },
          where: "window",
        })
        const opened = callsOf(home).filter((args) => args.includes("-g"))
        assert.deepStrictEqual(opened, [[folder, "-g", `${folder}/${WEBHOOKS_FILE}:41:1`]])

        yield* sandbox.Happen({ cue: "go-on" })
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)
    }),
  )

  it.live("refuses a folder that is not one, and a file outside the folder", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()
        const folder = join(home, USER_HOME, "work")
        mkdirSync(folder, { recursive: true })
        const at = {
          line: 3,
          column: null,
          endLine: null,
          find: null,
          diffWith: null,
          toolUse: null,
        }
        const refusals = yield* Effect.forEach(
          [
            { folder: "relative/folder", at: null },
            { folder: join(home, "nowhere"), at: null },
            { folder: `${folder}\n`, at: null },
            { folder, at: { ...at, file: "../outside.ts" } },
            { folder, at: { ...at, file: "/etc/hosts" } },
          ],
          (payload) => Effect.flip(client.OpenEditor({ ...payload, where: "window" })),
        )
        assert.deepStrictEqual(
          refusals.map((refused) => refused._tag),
          ["Refused", "Refused", "Refused", "Refused", "Refused"],
        )
        // Beside the conversation, the same refusals, before code-server starts.
        const besides = yield* Effect.forEach(
          [
            { folder: join(home, "nowhere"), at: null },
            { folder, at: { ...at, file: "../outside.ts" } },
          ],
          (payload) => Effect.flip(client.OpenEditor({ ...payload, where: "beside" })),
        )
        assert.deepStrictEqual(
          besides.map((refused) => refused._tag),
          ["Refused", "Refused"],
        )
        assert.deepStrictEqual(
          callsOf(home).filter((args) => args.includes("-g") || args.includes(folder)),
          [],
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "empty" })), Effect.scoped)
    }),
  )

  it.live(
    "the extension, in my VS Code: added, it opens 41 to 43, and its selection lands in the page focused last",
    () =>
      Effect.gen(function* () {
        let hostPid = 0
        yield* Effect.gen(function* () {
          const sandbox = yield* sandboxClient
          const sessions = yield* HeldSessions
          const hub = yield* SandboxScripted
          const client = yield* pluginClient(VsCode)
          const { home } = yield* sandbox.ListSandboxInfo()
          const userHome = join(home, USER_HOME)
          const folder = join(home, "repos", REPO)
          const file = join(folder, WEBHOOKS_FILE)

          // Not added yet: added by my click, through the fake `code`.
          const before = yield* until(client.WatchEditors(), (state) => state.mine !== null)
          assert.strictEqual(before.mine?.companion, "missing")
          const rendezvous = before.rendezvous ?? ""
          assert.match(rendezvous, /daive-\d+-sandbox-[0-9a-f]{6}$/)
          yield* client.AddCompanion()
          const install = callsOf(home).find((args) => args.includes("--install-extension")) ?? []
          assert.strictEqual(install[0], "--install-extension")
          assert.match(install[1] ?? "", /\/daive-companion-[0-9a-f]{12}\.vsix$/)
          assert.strictEqual(install[2], "--force")
          assert.ok(existsSync(install[1] ?? ""))
          yield* until(client.WatchEditors(), (state) => state.mine?.companion === "current")
          const extension = join(userHome, ".vscode", "extensions", "daive.daive-companion")
          assert.ok(existsSync(join(extension, "extension.cjs")))
          assert.ok(existsSync(join(extension, "main.js")))

          // The first edit, opened from its card: `code` shows the window, the extension the lines.
          yield* sandbox.PlayConversation({ conversation: "signs-webhooks" })
          const session = yield* sessions.create({
            cwd: folder,
            title: "Sign the outgoing webhooks",
            grant: ME_GRANT,
          })
          yield* sessions.send(session.id, "Sign the webhooks, and check the receivers.")
          yield* Effect.gen(function* () {
            while (!hub.waitedFor.includes("go-on")) yield* Effect.sleep("5 millis")
          }).pipe(Effect.timeout("10 seconds"))
          const first = yield* sessions.watch(session.id).pipe(
            Stream.map(({ event }) => event),
            Stream.filter((event) => event._tag === "ToolUse" && event.tool === "Edit"),
            Stream.runHead,
            Effect.map(Option.getOrThrow),
            Effect.timeout("10 seconds"),
          )
          if (first._tag !== "ToolUse") return assert.fail("not an edit")
          const input = first.input as {
            readonly file_path: string
            readonly old_string: string
            readonly new_string: string
          }
          yield* client.OpenEditor({
            folder,
            at: {
              file: input.file_path,
              line: null,
              column: null,
              endLine: 43,
              find: findOf(input),
              diffWith: null,
              toolUse: first.id,
            },
            where: "window",
          })
          assert.deepStrictEqual(
            callsOf(home).filter((args) => args.includes("-g")),
            [[folder, "-g", `${file}:41:1`]],
          )
          const shown = yield* eventually(() =>
            hostEvents(userHome).find((event) => event.event === "shown"),
          )
          assert.deepStrictEqual([shown.file, shown.from, shown.to], [file, 41, 43])
          const hosts = readdirSync(join(userHome, ".vscode", "hosts"))
          hostPid = Number(readFileSync(join(userHome, ".vscode", "hosts", hosts[0] ?? ""), "utf8"))
          assert.ok(alive(hostPid))

          // The window, as the settings see it: current, on the folder and its session.
          const state = yield* until(
            client.WatchEditors(),
            (now) =>
              now.windows.length === 1 && now.windows[0]?.sessions.includes(session.id) === true,
          )
          const window = state.windows[0]
          assert.deepStrictEqual(
            [window?.beside, window?.current, window?.folder],
            [false, true, realpathSync(folder)],
          )

          // Against HEAD: the git extension's comparison, on the same lines.
          yield* client.OpenEditor({
            folder,
            at: {
              file: WEBHOOKS_FILE,
              line: 41,
              column: null,
              endLine: 43,
              find: null,
              diffWith: "HEAD",
              toolUse: null,
            },
            where: "window",
          })
          const diff = yield* eventually(() =>
            hostEvents(userHome).find((event) => event.event === "diff"),
          )
          assert.deepStrictEqual(
            [diff.left, diff.file, diff.from, diff.to],
            [`git:${file}?HEAD`, file, 41, 43],
          )

          // Two pages listen; `⌥D` goes to the one focused last, and only to it.
          const received = (page: string) =>
            Effect.gen(function* () {
              const asks = yield* Ref.make<ReadonlyArray<EditorAsk>>([])
              const fiber = yield* client.WatchEditorAsks({ client: page }).pipe(
                Stream.runForEach((ask) => Ref.update(asks, (all) => [...all, ask])),
                Effect.forkScoped,
              )
              return { asks, fiber }
            })
          const a = yield* received("page-a")
          const b = yield* received("page-b")
          yield* Effect.sleep("300 millis")
          yield* client.Focused({ client: "page-a" })
          yield* client.Focused({ client: "page-b" })
          const mention = () =>
            appendFileSync(
              join(userHome, HOST_COMMANDS),
              `${JSON.stringify({ command: "daive.mention" })}\n`,
            )
          mention()
          const toB = yield* eventually(() => {
            const asks = Effect.runSync(Ref.get(b.asks))
            return asks.length > 0 ? asks : undefined
          })
          assert.deepStrictEqual(toB.length, 1)
          const ask = toB[0]
          if (ask?._tag !== "Mention") return assert.fail("not a mention")
          assert.strictEqual(ask.text, "@src/webhooks.ts#41-43 ")
          // The folder's sessions, the latest first: the one I just wrote to.
          assert.strictEqual(ask.sessions[0], session.id)
          yield* Effect.sleep("300 millis")
          assert.deepStrictEqual(yield* Ref.get(a.asks), [])
          yield* client.Focused({ client: "page-a" })
          mention()
          yield* eventually(() => {
            const asks = Effect.runSync(Ref.get(a.asks))
            return asks.length > 0 ? asks : undefined
          })
          assert.strictEqual((yield* Ref.get(b.asks)).length, 1)
          yield* Fiber.interrupt(a.fiber)
          yield* Fiber.interrupt(b.fiber)

          // No token of Daive in the rendezvous, nor on its socket; the rendezvous is mine alone.
          const token = (yield* accessHeaders).authorization.replace(/^Bearer /, "")
          assert.ok(token.length > 0)
          assert.strictEqual(statSync(rendezvous).mode & 0o777, 0o700)
          const files = readdirSync(rendezvous).filter((name) => name.endsWith(".json"))
          assert.strictEqual(files.length, 1)
          const content = readFileSync(join(rendezvous, files[0] ?? ""), "utf8")
          assert.strictEqual(statSync(join(rendezvous, files[0] ?? "")).mode & 0o777, 0o600)
          assert.notInclude(content, token)
          const { socket } = JSON.parse(content) as { readonly socket: string }
          const hello = {
            _tag: "Hello",
            v: 1,
            companion: "000000000000",
            window: "raw",
            beside: false,
            folders: [folder],
            app: "test",
          }
          const welcome = yield* exchange(socket, hello)
          assert.match(welcome[0] ?? "", /"_tag":"Welcome"/)
          const elsewhere = yield* exchange(socket, { ...hello, folders: ["/"] })
          assert.deepStrictEqual(
            elsewhere.map((line) => JSON.parse(line)),
            [{ _tag: "Bye", reason: "folder" }],
          )
          const later = yield* exchange(socket, { ...hello, v: 2 })
          assert.deepStrictEqual(
            later.map((line) => JSON.parse(line)),
            [{ _tag: "Bye", reason: "version" }],
          )
          for (const line of [...welcome, ...elsewhere, ...later]) assert.notInclude(line, token)
          yield* sandbox.Happen({ cue: "go-on" })
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)

        // Its Daive gone, the fake extension host stops: nothing is left behind.
        yield* Effect.gen(function* () {
          while (alive(hostPid)) yield* Effect.sleep("50 millis")
        }).pipe(Effect.timeout("5 seconds"))
      }),
  )

  it.live(
    "Why is this line here: turn 1's sentence follows its moved lines, and brings the page back to it",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()
        const userHome = join(home, USER_HOME)
        const folder = join(home, "repos", REPO)
        const file = join(folder, WEBHOOKS_FILE)
        const ask = (asked: Readonly<Record<string, unknown>>) =>
          appendFileSync(join(userHome, HOST_COMMANDS), `${JSON.stringify(asked)}\n`)

        yield* client.AddCompanion()
        yield* until(client.WatchEditors(), (state) => state.mine?.companion === "current")
        yield* sandbox.PlayConversation({ conversation: "signs-webhooks" })
        const session = yield* sessions.create({
          cwd: folder,
          title: "Sign the outgoing webhooks",
          grant: ME_GRANT,
        })
        yield* sessions.send(session.id, "Sign the webhooks, and check the receivers.")
        yield* Effect.gen(function* () {
          while (!hub.waitedFor.includes("go-on")) yield* Effect.sleep("5 millis")
        }).pipe(Effect.timeout("10 seconds"))
        const first = yield* sessions.watch(session.id).pipe(
          Stream.filter(({ event }) => event._tag === "ToolUse" && event.tool === "Edit"),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
          Effect.timeout("10 seconds"),
        )
        if (first.event._tag !== "ToolUse") return assert.fail("not an edit")
        const toolUse = first.event.id
        const input = first.event.input as {
          readonly file_path: string
          readonly old_string: string
          readonly new_string: string
        }
        const openAt = (line: number | null, find: ReturnType<typeof findOf> | null) =>
          client.OpenEditor({
            folder,
            at: {
              file: WEBHOOKS_FILE,
              line,
              column: null,
              endLine: line === null ? null : line + 2,
              find,
              diffWith: null,
              toolUse,
            },
            where: "window",
          })
        yield* openAt(null, findOf(input))

        // The kinds of decoration: the bar on the lines, the words at the end of the cursor's.
        const types = yield* eventually(() => {
          const made = hostEvents(userHome).filter((event) => event.event === "decorationType")
          return made.length >= 2 ? made : undefined
        })
        const bar = types.find(
          (event) => (event.options as { isWholeLine?: boolean }).isWholeLine === true,
        )?.key
        const words = types.find((event) => event.key !== bar)?.key
        interface Painted {
          readonly from: number
          readonly to: number
          readonly text: string | null
          readonly hover: string | null
          readonly trusted: { readonly enabledCommands: ReadonlyArray<string> } | null
        }
        /** What the editor of the file shows last of a kind of decoration. */
        const painted = (type: unknown): ReadonlyArray<Painted> | undefined => {
          const last = hostEvents(userHome)
            .filter(
              (event) => event.event === "decorated" && event.type === type && event.file === file,
            )
            .at(-1)
          return last === undefined ? undefined : (last.marks as ReadonlyArray<Painted>)
        }
        const sentence =
          "The body is sent unsigned from one place. I sign it there with the shared secret."
        const signed = yield* eventually(() =>
          painted(bar)?.find((mark) => mark.from === 41 && mark.to === 43),
        )
        assert.include(signed.hover ?? "", "command:daive.show?")
        assert.include(signed.hover ?? "", "Claude · turn 1 · ")
        assert.deepStrictEqual(signed.trusted?.enabledCommands, [
          "daive.show",
          "daive.showChange",
          "daive.ask",
        ])
        const shown = yield* eventually(() =>
          hostEvents(userHome).find((event) => event.event === "shown"),
        )
        assert.deepStrictEqual([shown.from, shown.to], [41, 43])
        const atCursor = yield* eventually(() =>
          painted(words)?.find((mark) => mark.text !== null && mark.from === 43),
        )
        assert.strictEqual(atCursor.text, `Claude · turn 1 · ${sentence.slice(0, 59).trimEnd()}…`)

        // Twelve lines written above: the bar and the sentence follow the signed lines.
        yield* sandbox.Happen({ cue: "go-on" })
        const moved = yield* eventually(() =>
          painted(bar)?.find((mark) => mark.from === 53 && mark.to === 55),
        )
        assert.include(moved.hover ?? "", "Claude · turn 1 · ")
        assert.isUndefined(painted(bar)?.find((mark) => mark.from === 41 && mark.to === 43))
        ask({ cursor: 54 })
        const followed = yield* eventually(() =>
          painted(words)?.find((mark) => mark.text !== null && mark.from === 54),
        )
        assert.include(followed.text ?? "", "Claude · turn 1 · The body is sent unsigned")

        // `⧉` of the edit goes where its lines are now, even from the line it had.
        const before = hostEvents(userHome).filter((event) => event.event === "shown").length
        yield* openAt(41, null)
        const again = yield* eventually(() => {
          const all = hostEvents(userHome).filter((event) => event.event === "shown")
          return all.length > before ? all.at(-1) : undefined
        })
        assert.deepStrictEqual([again.file, again.from, again.to], [file, 53, 55])

        // The hover's links: the page goes to the sentence, my message gets the lines.
        const asks = yield* Ref.make<ReadonlyArray<EditorAsk>>([])
        const listening = yield* client.WatchEditorAsks({ client: "page" }).pipe(
          Stream.runForEach((one) => Ref.update(asks, (all) => [...all, one])),
          Effect.forkScoped,
        )
        yield* Effect.sleep("300 millis")
        yield* client.Focused({ client: "page" })
        ask({ command: "daive.show", args: [{ file, line: 54 }] })
        const show = yield* eventually(() => Effect.runSync(Ref.get(asks))[0])
        if (show._tag !== "Show") return assert.fail("not a show")
        assert.deepStrictEqual([show.session, show.seq], [session.id, first.seq])
        ask({ command: "daive.ask" })
        const mention = yield* eventually(() => Effect.runSync(Ref.get(asks))[1])
        if (mention._tag !== "Mention") return assert.fail("not a mention")
        assert.strictEqual(mention.text, "@src/webhooks.ts#53-55 (turn 1) ")
        yield* Fiber.interrupt(listening)

        // Show the change: the file against itself, the edit put back to what it replaced.
        ask({ command: "daive.showChange" })
        const change = yield* eventually(() =>
          hostEvents(userHome).find((event) => event.event === "diff"),
        )
        assert.match(String(change.left), /^daive-before:/)
        assert.strictEqual(change.file, file)
        assert.notInclude(String(change.leftText), "const stamp")
        assert.include(String(change.leftText), "export const verify")
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
