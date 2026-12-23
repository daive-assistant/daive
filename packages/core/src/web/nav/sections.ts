import type { CoreNavEntry } from "@daive/sdk/web"
import { Puzzle } from "lucide-react"
import { nav as automationsNav } from "../features/automations/nav.ts"
import { nav as deskNav } from "../features/desk/nav.ts"
import { nav as eventsNav } from "../features/events/nav.ts"
import { nav as runsNav } from "../features/runs/nav.ts"
import { nav as schemasNav } from "../features/schemas/nav.ts"
import { nav as sessionsNav } from "../features/sessions/nav.ts"
import { nav as settingsNav } from "../features/settings/nav.ts"
import { nav as variablesNav } from "../features/variables/nav.ts"
import { nav as workspacesNav } from "../features/workspaces/nav.ts"
import { ShellMessages } from "../messages.ts"

/** The shell's own entry: its Plugins page, at the foot. */
const shell: ReadonlyArray<CoreNavEntry> = [
  {
    label: ShellMessages.text("pluginsTitle"),
    icon: Puzzle,
    path: "/plugins",
    category: "bottom",
    order: 10,
  },
]

/**
 * The core's entries of the sidebar: the shell's, then every feature's, from its `nav.ts`, where
 * each says its category and its order (the Desk at the top, Sessions and Runs in Claude, Automations in theirs,
 * Workspaces in Work, Schemas and Variables in Tooling, Plugins and Settings at the foot). A feature changes its own `nav.ts`; this list gains one line per feature.
 */
export const coreNav: ReadonlyArray<CoreNavEntry> = [
  ...shell,
  ...deskNav,
  ...sessionsNav,
  ...settingsNav,
  ...workspacesNav,
  ...runsNav,
  ...automationsNav,
  ...schemasNav,
  ...eventsNav,
  ...variablesNav,
]
