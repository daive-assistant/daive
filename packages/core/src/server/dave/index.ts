/**
 * The Dave context: the one conversation, beside every page, that changes my Daive with me. What I
 * can make comes from the core and from each plugin (`CraftRegistry`, the SDK's `Crafts`); Dave
 * writes the files, within what `SessionReach` says, and checks them (`CraftToolsLive`). Its tools
 * on my settings, my automations and my spaces are the app's (`app/DaveTools.ts`).
 */
export { CraftRegistry, type OwnedCraft } from "./application/CraftRegistry.ts"
export { CraftToolsLive } from "./application/CraftTools.ts"
export { Dave } from "./application/Dave.ts"
export { onlyDave } from "./application/onlyDave.ts"
export { coreTool, DAVE_TOOLS, linkOf } from "./domain/instructions.ts"
export { type Change, pluginChanges, preferenceChanges } from "./domain/settings.ts"
export { DaveHandlers } from "./rpc/handlers.ts"
