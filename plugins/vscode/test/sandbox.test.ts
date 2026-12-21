import { existsSync, mkdirSync, readFileSync } from "node:fs"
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
import { Effect, Option, Stream } from "effect"
import { CODE_CALLS, REPO, WEBHOOKS_FILE } from "../src/sandbox/index.ts"
import { VsCode } from "../src/shared/index.ts"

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

describe("the sandbox of the VS Code example", () => {
  it.live("Ma fenêtre: the first edit opens in my window at line 41", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()

        // The fake `code` is the editor found, on the sandbox's own `PATH`.
        const editors = yield* until(client.WatchEditors(), (state) => state.mine !== null)
        assert.deepStrictEqual(
          [editors.mine?.program, editors.mine?.version, editors.where],
          ["code", "1.151.0", "window"],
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
        // `beside` waits for code-server, which a later step brings.
        const beside = yield* Effect.flip(client.OpenEditor({ folder, at: null, where: "beside" }))
        assert.strictEqual(beside._tag, "Refused")
        assert.deepStrictEqual(
          callsOf(home).filter((args) => args.includes("-g") || args.includes(folder)),
          [],
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "empty" })), Effect.scoped)
    }),
  )
})
