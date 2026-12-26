import { PermissionRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { PermissionRegistry } from "../application/PermissionRegistry.ts"

/** `PermissionRpcs`: each handler hands over to the registry. */
export const PermissionHandlers = PermissionRpcs.toLayer(
  Effect.gen(function* () {
    const permissions = yield* PermissionRegistry
    return PermissionRpcs.of({
      WatchPermissions: () => permissions.changes,
      SetPermissions: (change) => permissions.set(change),
    })
  }),
)
