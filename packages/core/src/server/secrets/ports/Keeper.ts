import type { BridgeProblem, SecretRefused, SecretUse, VaultState } from "@daive/sdk/contracts"
import { Context, type Effect, type Stream } from "effect"
import type { BrokeredRequest, SecretGesture, Verdict } from "../../../keeper/index.ts"

/** The answer of a request the keeper sent, with no value of a secret left in it. */
export interface KeeperAnswer {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array
}

/** The gestures of the keeper's page, without it: on fake secrets alone. */
export interface TheatreGestures {
  readonly put: (gesture: SecretGesture) => Effect.Effect<void>
  readonly drop: (owner: string, name: string) => Effect.Effect<void>
  /** Adds a bridge of a type a plugin brings (`<plugin>/<type>`), and gives its id. */
  readonly addBridge: (
    type: string,
    label: string,
    settings: Readonly<Record<string, string>>,
  ) => Effect.Effect<string>
  readonly approveUse: (use: SecretUse) => Effect.Effect<void>
  /** Opens it again after a lock. */
  readonly unlock: Effect.Effect<void>
}

/**
 * The keeper, as the server reaches it: it names a secret and never receives one. The real one is
 * another process; a sandbox's and a test's run in this one, on fakes.
 */
export class Keeper extends Context.Service<
  Keeper,
  {
    /** The vault now, then on every change. */
    readonly changes: Stream.Stream<VaultState>
    readonly state: Effect.Effect<VaultState>
    /** Whether a request may leave now or must be shown to me first; refused, it says why. */
    readonly judge: (request: BrokeredRequest) => Effect.Effect<Verdict, SecretRefused>
    readonly send: (
      request: BrokeredRequest,
      body: Uint8Array | null,
    ) => Effect.Effect<KeeperAnswer, SecretRefused>
    /** Puts before me, on the keeper's page, the secrets some code of mine asks to use. */
    readonly requestUse: (use: SecretUse) => Effect.Effect<void, SecretRefused>
    readonly testBridge: (id: string) => Effect.Effect<BridgeProblem | null, SecretRefused>
    readonly lock: Effect.Effect<void, SecretRefused>
    /** What a sandbox or a test does in my place, on fakes: `null` in the real app. */
    readonly theatre: TheatreGestures | null
  }
>()("@daive/core/server/secrets/Keeper") {}
