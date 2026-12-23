import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { BridgeProblem, SecretUse, VaultState } from "./Vault.ts"

/** The vault, as the web sees it. No value goes through here: I type them on the keeper's page. */
export class SecretsRpcs extends RpcGroup.make(
  Rpc.make("WatchVault", { success: VaultState, stream: true }),
  /** Locks it at once: what is on its way is cut. It only takes away, so it asks for nothing. */
  Rpc.make("LockVault", { error: Refused }),
  /** Puts on the vault's page what a script asks to use: I approve it there, or not. */
  Rpc.make("RequestSecretUse", { payload: SecretUse, error: Refused }),
  /** Whether a bridge opens with what I gave it, reading no value: `null` when it does. */
  Rpc.make("TestBridge", {
    payload: { id: Schema.String },
    success: Schema.NullOr(BridgeProblem),
    error: Refused,
  }),
) {}
