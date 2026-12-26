import { coreCatalogs } from "@daive/sdk/contracts"
import { type AnyCatalog, CatalogRegistry } from "@daive/sdk/i18n"
import { componentsCatalogs } from "@daive/sdk/ui"
import { sdkWebCatalogs } from "@daive/sdk/web"
import { AutomationsWebMessages } from "./features/automations/index.ts"
import { CatalogWebMessages } from "./features/catalog/index.ts"
import { DaveWebMessages } from "./features/dave/index.ts"
import { DeskWebMessages } from "./features/desk/index.ts"
import { EventsWebMessages } from "./features/events/index.ts"
import { FunctionsWebMessages } from "./features/functions/index.ts"
import { NotificationsWebMessages } from "./features/notifications/index.ts"
import { PermissionsWebMessages } from "./features/permissions/index.ts"
import { RadarWebMessages } from "./features/radar/index.ts"
import { ReviewsWebMessages } from "./features/reviews/index.ts"
import { RunsWebMessages } from "./features/runs/index.ts"
import { SchemasWebMessages } from "./features/schemas/index.ts"
import { SecretsWebMessages } from "./features/secrets/index.ts"
import { SessionsWebMessages } from "./features/sessions/index.ts"
import { ClaudeWebMessages } from "./features/settings/index.ts"
import { SettingsWebMessages } from "./features/settings/messages.ts"
import { SpacesWebMessages } from "./features/spaces/index.ts"
import { SyncWebMessages } from "./features/sync/index.ts"
import { VariablesWebMessages } from "./features/variables/index.ts"
import { WorkspacesWebMessages } from "./features/workspaces/index.ts"
import { ShellMessages } from "./messages.ts"

/**
 * The web's own catalogs: the shell's, then each feature's (its `messages.ts`); this list gains
 * one line per feature.
 */
export const shellCatalogs: ReadonlyArray<AnyCatalog> = [
  ShellMessages,
  SessionsWebMessages,
  SettingsWebMessages,
  ClaudeWebMessages,
  SecretsWebMessages,
  WorkspacesWebMessages,
  NotificationsWebMessages,
  SyncWebMessages,
  SchemasWebMessages,
  EventsWebMessages,
  VariablesWebMessages,
  FunctionsWebMessages,
  PermissionsWebMessages,
  CatalogWebMessages,
  RunsWebMessages,
  AutomationsWebMessages,
  DeskWebMessages,
  ReviewsWebMessages,
  RadarWebMessages,
  SpacesWebMessages,
  DaveWebMessages,
]

/**
 * The one registry of the interface: the core's catalogs (what the server sends), the UI's, the
 * SDK's web pieces', the shell's and the features'. Each plugin's are registered as it loads
 * (`PluginsProvider`).
 */
export const registry = new CatalogRegistry()

for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  ...shellCatalogs,
]) {
  registry.register(catalog)
}
