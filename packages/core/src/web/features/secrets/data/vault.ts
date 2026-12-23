import { DaiveClient } from "@daive/sdk/web"

/** Locks the vault at once: what is on its way with a secret is cut. */
export const lockVaultAtom = DaiveClient.mutation("LockVault")
