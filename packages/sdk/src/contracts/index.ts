/**
 * What every side of Daive shares (the server, the web, the plugins): schemas, RPC groups, pure
 * functions and the core's message catalogs. Nothing here runs on one side only.
 */
import type { AnyCatalog } from "../i18n/index.ts"
import { PlatformMessages } from "./platform/messages.ts"
import { PlatformRpcs } from "./platform/PlatformRpcs.ts"
import { PluginsMessages } from "./plugins/messages.ts"
import { PluginRpcs } from "./plugins/Plugin.ts"

export * from "./platform/messages.ts"
export * from "./platform/PlatformRpcs.ts"
export * from "./plugins/Manifest.ts"
export * from "./plugins/messages.ts"
export * from "./plugins/Plugin.ts"
export * from "./values/Issue.ts"
export * from "./values/Refused.ts"
export * from "./values/Text.ts"

/** Every RPC of the core, served on one WebSocket at `CORE_RPC_PATH`. */
export const CoreRpcs = PlatformRpcs.merge(PluginRpcs)

/** The core's message catalogs, to register in the web's and the server's `CatalogRegistry`. */
export const coreCatalogs: ReadonlyArray<AnyCatalog> = [PluginsMessages, PlatformMessages]
