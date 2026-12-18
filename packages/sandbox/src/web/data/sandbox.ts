import { SANDBOX_RPC_PATH, SandboxRpcs } from "@daive/sdk/contracts"
import { accessProtocols, DaiveClient, retryReads, watchAtom } from "@daive/sdk/web"
import { Effect, Layer } from "effect"
import { Atom, AtomRpc } from "effect/reactivity"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"

/**
 * The sandbox's own RPCs (`SandboxRpcs`), on their WebSocket at `SANDBOX_RPC_PATH` of the page's
 * own origin, in JSON, with the run's access token (in development, Vite forwards `/rpc` to the
 * server). Beside them, the Devtools only save the theme, as the person's preferences.
 */
export class SandboxClient extends AtomRpc.Service<SandboxClient>()("@daive/sandbox/web/Client", {
  group: SandboxRpcs,
  protocol: RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
    Layer.provide(
      Layer.unwrap(
        Effect.sync(() =>
          Socket.layerWebSocket(
            `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}${SANDBOX_RPC_PATH}`,
            { protocols: accessProtocols() },
          ),
        ),
      ),
    ),
    Layer.provide([Socket.layerWebSocketConstructorGlobal, RpcSerialization.layerJson]),
  ),
  makeEffect: RpcClient.make(SandboxRpcs, { flatten: true }).pipe(Effect.map(retryReads)),
}) {}

/** What the sandbox's info is read again after: a pace. */
export const INFO_KEYS = ["devtools.info"]

/** What the fake writes are read again after: a cue, which may have a plugin write. */
export const WRITES_KEYS = ["devtools.fakeWrites"]

/** The sandbox: its home, base, pace, the seeds it can start again on. */
export const sandboxInfoAtom = SandboxClient.query("ListSandboxInfo", undefined, {
  reactivityKeys: INFO_KEYS,
})

export const cuesAtom = SandboxClient.query("ListCues", undefined)

/** Every write the fake remotes took, the latest first; read again after a cue and on a poll. */
export const fakeWritesAtom = SandboxClient.query(
  "ListFakeWrites",
  {},
  { reactivityKeys: WRITES_KEYS },
)

/** The faults that hold, followed live: the button's badge reads it on every page. */
export const faultsAtom = watchAtom(SandboxClient, "WatchFaults", undefined).pipe(Atom.keepAlive)

export const happenAtom = SandboxClient.mutation("Happen")
export const setFaultAtom = SandboxClient.mutation("SetFault")
export const clearFaultAtom = SandboxClient.mutation("ClearFault")
export const setPaceAtom = SandboxClient.mutation("SetPace")
export const restartAtom = SandboxClient.mutation("RestartSandbox")
export const playConversationAtom = SandboxClient.mutation("PlayConversation")

/**
 * The sessions the tab "Speed" holds to measure, and the messages it sends them: its three writers,
 * closed once measured.
 */
export const createSessionAtom = DaiveClient.mutation("CreateSession")
export const sendToSessionAtom = DaiveClient.mutation("SendToSession")
export const closeSessionAtom = DaiveClient.mutation("CloseSession")

/**
 * Saves the theme in the person's preferences: the shell follows them (`WatchPreferences`) and
 * repaints. Kept alive: a save whose last reader leaves is not cut.
 */
export const saveThemeAtom = DaiveClient.mutation("SetPreferences").pipe(Atom.keepAlive)
