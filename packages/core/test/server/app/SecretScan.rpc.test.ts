import { CORE_RPC_PATH, CoreRpcs, keyedAfter, ME_GRANT, type WorkNode } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeSocket } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Redacted, Stream } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSchema, RpcSerialization } from "effect/rpc"
import { Secrets } from "../../../src/server/settings/index.ts"
import {
  accessHeaders,
  coreClient,
  HeldSessions,
  Scripted,
  TestApp,
} from "../../../src/testing/index.ts"
import { eventually, first, GREETER, taskLabelled, tasksWhen } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

const PLUGIN_SECRET = "plugin-secret-7f3a9c21e5b8"
const CORE_SECRET = "core-secret-0d4e6b2a9f17"
const TASK_SECRET = "task-secret-5b1e8d03c6a4"

/** The cue that ends the command in the background of `secret-tasks`. */
const PRINTS_END = "secret-tasks-end"

/**
 * A command in the background whose label, detail, output and summary hold a secret of the vault,
 * and one in the foreground, which Claude waits on, whose command holds it too.
 */
const SECRET_TASKS = conversation("secret-tasks", {
  turns: [
    [
      step.task({
        kind: "shell",
        label: `deploy --token ${TASK_SECRET}`,
        detail: `with ${TASK_SECRET}`,
        steps: [step.output(`key: ${TASK_SECRET}\n`), step.waitCue({ name: PRINTS_END })],
        end: { state: "done", summary: `Deployed with ${TASK_SECRET}.` },
      }),
      step.task({
        kind: "shell",
        label: `sleep ${TASK_SECRET}`,
        background: false,
        steps: [step.waitCue({ name: "never" })],
      }),
      step.say("Done waiting."),
    ],
  ],
})

/**
 * The core's WebSocket client, from the server's own address as the browser sends it, keeping
 * every frame the server sends as it came on the wire, before any schema reads it: a `Redacted`
 * field would hide a value once decoded.
 */
const recordingClient = (frames: Array<string>) =>
  Effect.gen(function* () {
    const address = yield* HttpServer.addressFormattedWith((it) => Effect.succeed(it))
    const access = yield* accessHeaders
    const socket = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    )
    const recording = Layer.effect(
      RpcClient.Protocol,
      Effect.gen(function* () {
        const inner = yield* RpcClient.Protocol
        return RpcClient.Protocol.of({
          ...inner,
          run: (clientId, f) =>
            inner.run(clientId, (data) => {
              frames.push(JSON.stringify(data))
              return f(data)
            }),
        })
      }),
    ).pipe(Layer.provide(socket))
    const protocol = yield* Layer.build(recording)
    return yield* RpcClient.make(CoreRpcs).pipe(Effect.provide(protocol))
  })

/** The node of `nodes` whose title is the literal `label`. */
const titled = (nodes: ReadonlyMap<string, WorkNode>, label: string) =>
  [...nodes.values()].find((node) => "literal" in node.title && node.title.literal === label)

/** What the client offers, by tag: the calls are made blindly, each RPC with an empty payload. */
type Blind = Record<
  string,
  (payload: object) => Effect.Effect<unknown, unknown> | Stream.Stream<unknown, unknown>
>

layer(TestApp({ plugins: [GREETER], conversations: [SECRET_TASKS] }), {
  excludeTestServices: true,
})("the secrets on the wire", (it) => {
  describe("every core RPC", () => {
    it.effect("answers without a stored secret's value", () =>
      Effect.gen(function* () {
        const frames: Array<string> = []
        const client = yield* recordingClient(frames)
        const secrets = yield* Secrets
        yield* secrets.set("core", "token", Redacted.make(CORE_SECRET))
        yield* client.SetPluginSecret({
          plugin: "greeter",
          name: "apiKey",
          value: Redacted.make(PLUGIN_SECRET),
        })
        yield* client.CheckPluginSettings({ plugin: "greeter" })

        // Every reading RPC, with what an empty payload gets: a list, the first state of a
        // stream, or a refusal.
        const blind = client as unknown as Blind
        const read = [...CoreRpcs.requests.values()].filter(
          (rpc) => rpc._tag.startsWith("Watch") || rpc._tag.startsWith("List"),
        )
        assert.isAbove(read.length, 5)
        const answeredTags: Array<string> = []
        for (const rpc of read) {
          const call = blind[rpc._tag]
          if (call === undefined) continue
          const answer = Effect.suspend(
            (): Effect.Effect<unknown, unknown> =>
              RpcSchema.isStreamSchema(rpc.successSchema)
                ? Stream.runHead(call({}) as Stream.Stream<unknown, unknown>)
                : (call({}) as Effect.Effect<unknown, unknown>),
          )
          // An RPC that needs a payload is refused by the client itself: nothing to read.
          const answered = yield* answer.pipe(
            Effect.timeoutOption("2 seconds"),
            Effect.as(true),
            Effect.catchCause(() => Effect.succeed(false)),
          )
          if (answered) answeredTags.push(rpc._tag)
        }

        for (const tag of ["WatchPluginSettings", "WatchPreferences", "WatchSessions"]) {
          assert.include(answeredTags, tag)
        }
        const wire = frames.join("\n")
        // The status went out, the value did not.
        assert.include(wire, '"hint":"e5b8"')
        assert.notInclude(wire, PLUGIN_SECRET)
        assert.notInclude(wire, CORE_SECRET)
      }),
    )
  })

  describe("the tasks of a session", () => {
    it.effect("show a secret in a label, a command, a summary or an output as •••", () =>
      Effect.gen(function* () {
        const frames: Array<string> = []
        const client = yield* recordingClient(frames)
        const hub = yield* Scripted
        yield* (yield* Secrets).set("core", "deploy", Redacted.make(TASK_SECRET))
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
        })
        yield* client.SendToSession({ id, text: "/conversation secret-tasks" })

        // The task, and what Claude waits on.
        const held = yield* tasksWhen(
          client.WatchSessionTasks({ id }),
          (it) => it.holdup !== null && it.tasks.size === 1,
        )
        const deploy = taskLabelled(held, "deploy --token •••")
        if (deploy === undefined) return yield* Effect.die("no task")
        assert.strictEqual(deploy.detail, "with •••")
        assert.strictEqual(held.holdup?.label, "sleep •••")

        // The tree of the work: its title, its detail and why the session waits.
        const nodes = yield* first(
          Stream.scan(
            client.WatchWork({ root: { _tag: "Live" } }),
            (): ReadonlyMap<string, WorkNode> => new Map(),
            (it, change) => keyedAfter(it, change),
          ),
          (it) =>
            titled(it, "deploy --token •••") !== undefined && it.get(`session:${id}`)?.why != null,
        ).pipe(Effect.timeout("15 seconds"))
        assert.deepStrictEqual(nodes.get(`session:${id}`)?.why, {
          key: "core.work.runningOn",
          params: { label: "sleep •••" },
        })

        // Its output.
        const output = yield* eventually(
          client.ReadSessionTaskOutput({ id, task: deploy.id }),
          (it) => it.text.includes("key:"),
        )
        assert.strictEqual(output.text, "key: •••\n")

        // Its end, told in the conversation.
        yield* hub.happen(PRINTS_END)
        // The conversation is read apart: the input of a call Claude makes is shown as Claude
        // wrote it, which is not a task's text.
        const ended = yield* first(
          (yield* coreClient).WatchSession({ id }),
          ({ event }) => event._tag === "TaskEnded",
        ).pipe(Effect.timeout("15 seconds"))
        if (ended.event._tag !== "TaskEnded") return yield* Effect.die("no end")
        assert.deepStrictEqual(
          [ended.event.label, ended.event.summary],
          ["deploy --token •••", "Deployed with •••."],
        )

        assert.notInclude(JSON.stringify(ended.event), TASK_SECRET)
        // The tasks, the tree and the output, as they went on the wire.
        const wire = frames.join("\n")
        assert.include(wire, "•••")
        assert.notInclude(wire, TASK_SECRET)
        yield* client.InterruptSession({ id })
      }),
    )
  })
})
