import { SecretRefused, type SecretUse, type VaultState } from "@daive/sdk/contracts"
import { Effect, Layer, SubscriptionRef } from "effect"
import {
  type BridgeEntry,
  type BrokeredRequest,
  KeeperCore,
  keeperCode,
  RefusedError,
  type SecretGesture,
  serveKeeper,
  storageIn,
  type VaultStorage,
} from "../../../keeper/index.ts"
import { Keeper } from "../ports/Keeper.ts"

export interface TheatreKeeperOptions {
  /** Its vault file's folder, or `null` for one in memory. */
  readonly home: string | null
  readonly bridges: ReadonlyArray<BridgeEntry>
  /** The port its page is served on; `null` serves none. */
  readonly port: number | null
}

const inMemory = (): VaultStorage => {
  let text: string | null = null
  return {
    read: () => text,
    write: (next) => {
      text = next
    },
    readPlain: () => null,
    dropPlain: () => undefined,
  }
}

const refusedOf = (error: unknown): Effect.Effect<never, SecretRefused> =>
  error instanceof RefusedError ? Effect.fail(new SecretRefused(error.refusal)) : Effect.die(error)

const asked = <A>(act: () => A): Effect.Effect<A, SecretRefused> =>
  Effect.try({ try: act, catch: (error) => error }).pipe(Effect.catch(refusedOf))

/** `request` as the real keeper gets it, written as JSON: what does not cross there fails here. */
const crossed = (request: BrokeredRequest): BrokeredRequest => JSON.parse(JSON.stringify(request))

/**
 * The keeper of a sandbox or a test, in this very process: the same vault, the same judgement and
 * the same requests, on fakes. It opens by itself and asks for no passphrase, so its secrets are
 * safe from nobody: the real app never composes it.
 */
const layer = (options: TheatreKeeperOptions): Layer.Layer<Keeper> =>
  Layer.effect(
    Keeper,
    Effect.gen(function* () {
      let page: string | null = null
      const core = new KeeperCore({
        storage: options.home === null ? inMemory() : storageIn(options.home),
        code: keeperCode(options.bridges),
        page: () => page,
        theatre: true,
        cost: { N: 2, r: 1, p: 1 },
      })
      yield* Effect.promise(() => core.start())
      const { port } = options
      if (port !== null) {
        const server = yield* Effect.acquireRelease(
          Effect.promise(() => serveKeeper({ core, port, key: null })),
          (served) => Effect.promise(() => served.close()),
        )
        page = `http://127.0.0.1:${server.port}`
      }
      const held = yield* SubscriptionRef.make<VaultState>(core.state())
      const context = yield* Effect.context()
      const stop = core.onChange(() =>
        Effect.runSyncWith(context)(SubscriptionRef.set(held, core.state())),
      )
      yield* Effect.addFinalizer(() => Effect.sync(stop))

      return Keeper.of({
        changes: SubscriptionRef.changes(held),
        state: Effect.sync(() => core.state()),
        judge: Effect.fn("secrets.Keeper.judge")((request: BrokeredRequest) =>
          asked(() => core.judge(crossed(request))),
        ),
        send: Effect.fn("secrets.Keeper.send")(
          (request: BrokeredRequest, body: Uint8Array | null) =>
            Effect.tryPromise({
              try: (signal) => core.send(crossed(request), body, signal),
              catch: (error) => error,
            }).pipe(Effect.catch(refusedOf)),
        ),
        requestUse: Effect.fn("secrets.Keeper.requestUse")((use: SecretUse) =>
          asked(() => core.requestUse(use)),
        ),
        testBridge: Effect.fn("secrets.Keeper.testBridge")((id: string) =>
          Effect.tryPromise({ try: () => core.testBridge(id), catch: (error) => error }).pipe(
            Effect.catch(refusedOf),
          ),
        ),
        lock: Effect.sync(() => core.lock()).pipe(Effect.withSpan("secrets.Keeper.lock")),
        theatre: {
          put: (gesture: SecretGesture) => Effect.promise(() => core.setSecret("", gesture)),
          drop: (owner: string, name: string) =>
            Effect.promise(() => core.removeSecret("", owner, name)),
          addBridge: (type: string, label: string, settings: Readonly<Record<string, string>>) =>
            Effect.promise(async () => {
              await core.addBridge("", type, label, settings)
              return core.state().bridges.at(-1)?.id ?? ""
            }),
          approveUse: (use: SecretUse) =>
            Effect.promise(async () => {
              core.requestUse(use)
              await core.approveUse("", use.user, use.digest)
            }),
          unlock: Effect.promise(() => core.unlock("")),
        },
      })
    }),
  )

export const TheatreKeeper = { layer }
