import { AppInfo } from "@daive/core/composition"
import { SANDBOX_RPC_PATH, SandboxRpcs } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { SandboxFaults } from "../SandboxFaults.ts"
import { SandboxWorld } from "../SandboxWorld.ts"

/** `SandboxRpcs`: each handler hands over to the sandbox's world or its faults. */
export const SandboxHandlers = SandboxRpcs.toLayer(
  Effect.gen(function* () {
    const world = yield* SandboxWorld
    const faults = yield* SandboxFaults
    return SandboxRpcs.of({
      ListSandboxInfo: () => world.info,
      ListCues: () => Effect.succeed(world.cues),
      Happen: ({ cue, args }) => world.happen(cue, args),
      ListFakeWrites: ({ plugin }) => world.writes(plugin),
      ListFaults: () => faults.list,
      WatchFaults: () => faults.changes,
      SetFault: ({ fault }) => faults.set(fault),
      ClearFault: ({ fault }) => faults.clear(fault),
      SetPace: ({ pace }) => world.setPace(pace),
      RestartSandbox: ({ seed }) => world.restart(seed),
      PlayConversation: ({ conversation, action }) => world.playConversation(conversation, action),
    })
  }),
)

/**
 * `SandboxRpcs` on their own WebSocket at `SANDBOX_RPC_PATH`, in JSON, behind `LocalOnly` as every
 * route of the app. Only a Daive in `sandbox` mode serves them: under any other, building the
 * route says why.
 */
export const SandboxRpcServer = Layer.unwrap(
  Effect.gen(function* () {
    const info = yield* AppInfo
    if (info.mode !== "sandbox") {
      return yield* Effect.die(new Error(`The sandbox routes are not served in ${info.mode} mode.`))
    }
    return RpcServer.layerHttp({
      group: SandboxRpcs,
      path: SANDBOX_RPC_PATH,
      protocol: "websocket",
    }).pipe(Layer.provide([SandboxHandlers, RpcSerialization.layerJson]))
  }),
)
