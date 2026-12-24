/**
 * The keeper's own surface, for the core: the server speaks its protocol, and the sandbox and the
 * tests run it in their process, where secrets are fakes. `main.ts` is the real one, started by
 * the `daive` command and imported by nobody.
 */
export { isRead } from "./broker.ts"
export { type BridgeEntry, keeperCode } from "./code.ts"
export { GestureRefused, KeeperCore, type SecretGesture } from "./KeeperCore.ts"
export { MASK, SECRET_MIN_LENGTH } from "./mask.ts"
export type { KeeperOrders, SetupOrders } from "./orders.ts"
export { originOf } from "./origins.ts"
export { namesInHeaders } from "./placeholders.ts"
export * from "./protocol.ts"
export { type KeeperServer, serveKeeper } from "./serve.ts"
export { declaredCallOf } from "./uses.ts"
export { PLAIN_FILE, storageIn, VAULT_FILE, type VaultStorage } from "./vaultFile.ts"
