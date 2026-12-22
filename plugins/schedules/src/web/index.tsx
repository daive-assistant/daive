import { daiveToolName, defineWebPlugin, type PaletteItem } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { CalendarClock, CirclePause, Plus } from "lucide-react"
import { ScheduleMessages } from "../messages.ts"
import { SchedulesPlugin } from "../shared/plugin.ts"
import { newRoute, pauseRoute, scheduleRoute } from "../shared/routes.ts"
import { foldName } from "../shared/sentence.ts"
import { ProposalCard } from "./components/ProposalCard.tsx"
import { PLUGIN_ID, schedulesAtom, schedulesBadgeAtom } from "./data/atoms.ts"
import { labelOf } from "./model/label.ts"
import { ScheduleDraftPage, ScheduleEditPage } from "./pages/ScheduleEditorPage.tsx"
import { SchedulePage } from "./pages/SchedulePage.tsx"
import { SchedulesPage } from "./pages/SchedulesPage.tsx"

/**
 * The palette's schedules, for what I type: New schedule, then Open and Pause
 * of each schedule whose label or name holds it (Pause only of those on here).
 */
const searchSchedules = Atom.family((query: string) =>
  Atom.map(schedulesAtom, (result) =>
    AsyncResult.map(result, (entries): ReadonlyArray<PaletteItem> => {
      const wanted = foldName(query)
      const fresh: PaletteItem = {
        key: `${PLUGIN_ID}.new`,
        title: ScheduleMessages.text("palette.new"),
        icon: Plus,
        keywords: ["new", "schedule", "create"],
        href: newRoute(),
      }
      const found = entries.filter(
        (entry) =>
          wanted === "" ||
          foldName(labelOf(entry)).includes(wanted) ||
          foldName(entry.name).includes(wanted),
      )
      return [
        fresh,
        ...found.flatMap((entry): ReadonlyArray<PaletteItem> => {
          const label = labelOf(entry)
          const open: PaletteItem = {
            key: `${PLUGIN_ID}.open.${entry.name}`,
            title: ScheduleMessages.text("palette.open", { label }),
            icon: CalendarClock,
            keywords: [label, entry.name],
            href: scheduleRoute(entry.name),
          }
          if (entry.here?.on !== true || entry.document === null) return [open]
          return [
            open,
            {
              key: `${PLUGIN_ID}.pause.${entry.name}`,
              title: ScheduleMessages.text("palette.pause", { label }),
              icon: CirclePause,
              keywords: [label, entry.name, "pause"],
              href: pauseRoute(entry.name),
            },
          ]
        }),
      ]
    }),
  ),
)

/**
 * The web side of the schedules: the list and the week ahead, a page for each schedule (its rule's
 * `editor`), the editor of one of mine and of a new one's draft. Its entry in the menu counts
 * « Asks first again » and « Needs my approval ». The palette offers New schedule, Open and Pause.
 */
export default defineWebPlugin(SchedulesPlugin, {
  // Claude's proposal shows as a card at once: the person creates it, or opens it, from there.
  toolCards: {
    [daiveToolName(PLUGIN_ID, "propose_schedule")]: {
      card: ProposalCard,
      open: true,
      label: ScheduleMessages.text("tool.proposeSchedule"),
    },
    [daiveToolName(PLUGIN_ID, "find_actions")]: {
      label: ScheduleMessages.text("tool.findActions"),
    },
    [daiveToolName(PLUGIN_ID, "find_workspaces")]: {
      label: ScheduleMessages.text("tool.findWorkspaces"),
    },
    [daiveToolName(PLUGIN_ID, "check_schedule")]: {
      label: ScheduleMessages.text("tool.checkSchedule"),
    },
  },
  pages: [
    { path: "/", component: SchedulesPage, title: ScheduleMessages.text("page.title") },
    // One page: a new schedule's editor stays as it is when its draft is made and gets its address.
    {
      path: "/new",
      component: ScheduleDraftPage,
      title: ScheduleMessages.text("editor.newTitle"),
      frame: "draft",
    },
    {
      path: "/d/:id",
      component: ScheduleDraftPage,
      title: ScheduleMessages.text("editor.newTitle"),
      frame: "draft",
    },
    { path: "/s/:name", component: SchedulePage, title: ScheduleMessages.text("page.title") },
    {
      path: "/s/:name/edit",
      component: ScheduleEditPage,
      title: ScheduleMessages.text("page.title"),
    },
  ],
  navigation: [
    {
      label: ScheduleMessages.text("nav"),
      icon: CalendarClock,
      order: 45,
      badge: schedulesBadgeAtom,
    },
  ],
  palette: [
    {
      id: `${PLUGIN_ID}.schedules`,
      group: ScheduleMessages.text("palette.group"),
      icon: CalendarClock,
      minQuery: 0,
      search: searchSchedules,
    },
  ],
})
