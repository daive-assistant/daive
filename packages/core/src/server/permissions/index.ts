/**
 * The permissions context: what acts without asking me, as the core and each plugin say it
 * (`PermissionRegistry`, the SDK's `Permissions`), and the changes I make on my page. Nothing is
 * kept here: each truth stays where it is judged.
 */
export { PermissionRegistry, type PermissionsSet } from "./application/PermissionRegistry.ts"
export { PermissionHandlers } from "./rpc/handlers.ts"
