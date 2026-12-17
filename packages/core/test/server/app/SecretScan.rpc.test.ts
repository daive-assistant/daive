import { CORE_RPC_PATH, CoreRpcs } from "@daive/sdk/contracts"
import { NodeSocket } from "@effect/platform-node"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Redacted, Stream } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSchema, RpcSerialization } from "effect/rpc"
import { Secrets } from "../../../src/server/settings/index.ts"
import { accessHeaders, TestApp } from "../../../src/testing/index.ts"
import { GREETER } from "../../helpers.ts"

const PLUGIN_SECRET = "plugin-secret-7f3a9c21e5b8"
const CORE_SECRET = "core-secret-0d4e6b2a9f17"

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

/** What the client offers, by tag: the calls are made blindly, each RPC with an empty payload. */
type Blind = Record<
  string,
  (payload: object) => Effect.Effect<unknown, unknown> | Stream.Stream<unknown, unknown>
>

layer(TestApp({ plugins: [GREETER] }), { excludeTestServices: true })(
  "the secrets on the wire",
  (it) => {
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
  },
)
