import {
  Deny,
  ME_GRANT,
  type RunningCommand,
  ranCommandOf,
  type Session,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, FileSystem, Redacted, Stream } from "effect"
import { Secrets } from "../../../src/server/settings/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { conversation, first, keyOf } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

/** A secret of the vault, which a command prints. */
const SECRET = "printed-secret-8d41f0c2a6"

/** A folder of its own, with one file in it, for a session to work in. */
const folder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-command-" })
  yield* fs.writeFileString(`${cwd}/marker.txt`, "here\n")
  return cwd
})

/** The command running in the session `id`, once `when` holds of it. */
const commandWhen = (id: string, when: (command: RunningCommand | null) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    return yield* first(client.WatchSessionCommand({ id }), when)
  })

/** The session `id` once it waits on a request; that request. */
const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

/** The first message of the conversation of `id`: what Claude got of the command. */
const firstMessage = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const entry = yield* first(
      client.WatchSession({ id }),
      ({ event }) => event._tag === "UserMessage",
    )
    return entry.event._tag === "UserMessage" ? entry.event.text : ""
  })

// Real processes and sockets: run on the live clock instead of TestClock.
layer(TestApp(), { excludeTestServices: true })("commands I run myself", (it) => {
  describe("from the composer or a block of Claude's", () => {
    it.effect("runs in the session's folder, then goes to Claude, who answers", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const cwd = yield* folder
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd })
        assert.isNull(yield* commandWhen(id, () => true))

        const run = yield* client.RunCommand({ id, command: "  ls; echo half >&2  " })
        assert.strictEqual(run.command, "ls; echo half >&2")
        assert.isNull(run.request)

        const message = yield* firstMessage(id)
        assert.deepStrictEqual(ranCommandOf(message), {
          command: "ls; echo half >&2",
          stdout: "marker.txt\n",
          stderr: "half\n",
          end: { _tag: "Exited", code: 0 },
        })
        // Claude answers it, as Claude Code does a `!` command.
        const said = yield* conversation(client.WatchSession({ id }))
        assert.strictEqual(said.at(-1), "TurnFinished")
        assert.isTrue(said.some((line) => line.startsWith("AssistantText: echo: <bash-input>")))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )

    it.effect("tells Claude how a failed command ended, its secrets scrubbed", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* (yield* Secrets).set("core", "printed", Redacted.make(SECRET))
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        yield* client.RunCommand({ id, command: `echo ${SECRET}; echo nope >&2; exit 3` })
        const message = yield* firstMessage(id)
        assert.notInclude(message, SECRET)
        const ran = ranCommandOf(message)
        assert.deepStrictEqual(ran?.end, { _tag: "Exited", code: 3 })
        assert.strictEqual(ran?.stderr, "nope\n")
        assert.notInclude(ran?.command ?? "", SECRET)
      }).pipe(Effect.provide(NodeServices.layer)),
    )

    it.effect("stops when I ask, and Claude gets what it printed so far", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        const { run } = yield* client.RunCommand({ id, command: "echo started; sleep 30" })
        // Shown as it runs, with what it printed so far.
        const shown = yield* commandWhen(id, (command) => command?.stdout === "started\n")
        assert.strictEqual(shown?.command, "echo started; sleep 30")

        // One at a time.
        const busy = yield* Effect.flip(client.RunCommand({ id, command: "ls" }))
        assert.strictEqual(keyOf(busy), "core.sessions.commandRunning")

        yield* client.StopCommand({ id, run })
        const ran = ranCommandOf(yield* firstMessage(id))
        assert.deepStrictEqual(ran?.end, { _tag: "Stopped" })
        assert.strictEqual(ran?.stdout, "started\n")
        // Shown no more once it ended.
        yield* commandWhen(id, (command) => command === null)
        const gone = yield* Effect.flip(client.StopCommand({ id, run }))
        assert.strictEqual(keyOf(gone), "core.sessions.commandNotRunning")
      }).pipe(Effect.provide(NodeServices.layer)),
    )

    it.effect("says so when Claude worked while it ran, and not when the session was idle", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const cwd = yield* folder
        // Idle all along: its message is plain.
        const calm = (yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd })).id
        yield* client.RunCommand({ id: calm, command: "true" })
        assert.isUndefined(ranCommandOf(yield* firstMessage(calm))?.overlapped)

        // A turn waits on a request while the command runs: its message waits for that turn.
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd })
        yield* client.SendToSession({ id, text: "ask cat marker.txt" })
        const request = yield* waitingOn(id)
        yield* client.RunCommand({ id, command: "sleep 1" })
        yield* commandWhen(id, (command) => command === null)
        yield* client.AnswerPermission({
          id,
          requestId: request.id,
          decision: new Deny({ reason: "no" }),
        })
        const entries = yield* client.WatchSession({ id }).pipe(
          Stream.takeUntil(
            ({ event }) => event._tag === "UserMessage" && ranCommandOf(event.text) !== null,
          ),
          Stream.runCollect,
        )
        const message = [...entries].flatMap(({ event }) =>
          event._tag === "UserMessage" ? [event.text] : [],
        )
        const ran = ranCommandOf(message.at(-1) ?? "")
        assert.strictEqual(ran?.command, "sleep 1")
        assert.isTrue(ran?.overlapped)
        assert.deepStrictEqual(ran?.end, { _tag: "Exited", code: 0 })
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )

    it.effect("refuses an empty command", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        const error = yield* Effect.flip(client.RunCommand({ id, command: "   " }))
        assert.strictEqual(keyOf(error), "core.sessions.emptyCommand")
      }),
    )
  })

  describe("from the card of a request of Claude's", () => {
    it.effect("answers the Bash call with what the command printed", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const cwd = yield* folder
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd })
        yield* client.SendToSession({ id, text: "ask cat marker.txt" })
        const request = yield* waitingOn(id)

        const run = yield* client.RunCommand({ id, command: "cat marker.txt", request: request.id })
        assert.strictEqual(run.request, request.id)
        const said = yield* conversation(client.WatchSession({ id }))
        assert.deepStrictEqual(said, [
          "UserMessage: ask cat marker.txt",
          "ToolUse",
          "PermissionAsked",
          "PermissionAnswered",
          said[4] ?? "",
          "AssistantText: Deny",
          "TurnFinished",
        ])
        // Claude's call gets the output as its result.
        const result = said[4] ?? ""
        assert.isTrue(result.startsWith("ToolResult: "))
        assert.deepStrictEqual(ranCommandOf(result, { anywhere: true }), {
          command: "cat marker.txt",
          stdout: "here\n",
          stderr: "",
          end: { _tag: "Exited", code: 0 },
        })
        // Nothing else was sent.
        assert.strictEqual(said.filter((line) => line.startsWith("UserMessage")).length, 1)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    )

    it.effect("refuses a request that waits on nothing", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        const error = yield* Effect.flip(
          client.RunCommand({ id, command: "ls", request: "no-such-request" }),
        )
        assert.strictEqual(keyOf(error), "core.sessions.notAsked")
      }),
    )

    it.effect("is refused for a session Daive does not hold", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const error = yield* Effect.flip(
          client.WatchSessionCommand({ id: "no-such-session" }).pipe(Stream.runHead),
        )
        assert.strictEqual(keyOf(error), "core.sessions.unknown")
      }),
    )
  })
})
