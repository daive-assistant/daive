import { Refused, type SecretRefused, SecretsRpcs, secretRefusedText } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Keeper } from "../ports/Keeper.ts"

const told = (refused: SecretRefused) => new Refused({ message: secretRefusedText(refused) })

/** `SecretsRpcs`: each handler hands over to the keeper. */
export const SecretsHandlers = SecretsRpcs.toLayer(
  Effect.gen(function* () {
    const keeper = yield* Keeper
    return {
      WatchVault: () => keeper.changes,
      LockVault: () => Effect.mapError(keeper.lock, told),
      RequestSecretUse: (use) => Effect.mapError(keeper.requestUse(use), told),
      TestBridge: ({ id }) => Effect.mapError(keeper.testBridge(id), told),
    }
  }),
)
