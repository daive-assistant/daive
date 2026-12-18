import { defineWebPlugin, type NavBadge } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Siren } from "lucide-react"
import { IncidentsMessages } from "../messages.ts"
import { Incidents } from "../shared/plugin.ts"
import { IncidentsPage, incidentsAtom } from "./IncidentsPage.tsx"

/** How many incidents are open, beside the page's name; none while none is. */
const badge = Atom.make((get): NavBadge | null => {
  const incidents = get(incidentsAtom)
  if (!AsyncResult.isSuccess(incidents) || incidents.value.length === 0) return null
  return { count: incidents.value.length, tone: "waiting" }
})

export default defineWebPlugin(Incidents, {
  pages: [{ path: "/", component: IncidentsPage, title: IncidentsMessages.text("title") }],
  navigation: [{ label: IncidentsMessages.text("title"), icon: Siren, badge }],
})
