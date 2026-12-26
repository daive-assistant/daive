import type { CoreRoute } from "@daive/sdk/web"
import { lazy } from "react"
import { routes as automationsRoutes } from "../features/automations/routes.ts"
import { routes as deskRoutes } from "../features/desk/routes.ts"
import { routes as eventsRoutes } from "../features/events/routes.ts"
import { routes as functionsRoutes } from "../features/functions/routes.ts"
import { routes as notificationsRoutes } from "../features/notifications/routes.ts"
import { routes as permissionsRoutes } from "../features/permissions/routes.ts"
import { routes as runsRoutes } from "../features/runs/routes.ts"
import { routes as schemasRoutes } from "../features/schemas/routes.ts"
import { routes as secretsRoutes } from "../features/secrets/routes.ts"
import { routes as sessionsRoutes } from "../features/sessions/routes.ts"
import { routes as settingsRoutes } from "../features/settings/routes.ts"
import { routes as spacesRoutes } from "../features/spaces/routes.ts"
import { routes as syncRoutes } from "../features/sync/routes.ts"
import { routes as variablesRoutes } from "../features/variables/routes.ts"
import { routes as workspacesRoutes } from "../features/workspaces/routes.ts"
import { ShellMessages } from "../messages.ts"

const PluginsPage = lazy(() => import("../pages/PluginsPage.tsx"))

/** The shell's own page: the plugins of the project. */
const shell: ReadonlyArray<CoreRoute> = [
  { pattern: "/plugins", page: PluginsPage, title: ShellMessages.text("pluginsTitle") },
]

/**
 * Every core route: the shell's, then each feature's, from its `routes.ts`. A feature changes its
 * own `routes.ts`; this list gains one line per feature. The first that matches wins; a plugin's
 * pages (`/p/<id>/…`) and Not found are the router's.
 */
export const coreRoutes: ReadonlyArray<CoreRoute> = [
  ...shell,
  ...deskRoutes,
  ...secretsRoutes,
  ...sessionsRoutes,
  ...settingsRoutes,
  ...workspacesRoutes,
  ...notificationsRoutes,
  ...syncRoutes,
  ...schemasRoutes,
  ...eventsRoutes,
  ...variablesRoutes,
  ...functionsRoutes,
  ...permissionsRoutes,
  ...runsRoutes,
  ...automationsRoutes,
  ...spacesRoutes,
]
