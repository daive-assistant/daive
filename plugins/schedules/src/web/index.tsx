import { daiveToolName, defineWebPlugin, type PaletteItem } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { CalendarClock, CirclePause, Plus } from "lucide-react"
import { ScheduleMessages } from "../messages.ts"
import { SchedulesPlugin } from "../shared/plugin.ts"
import { foldName } from "../shared/sentence.ts"
import { ProposalCard } from "./components/ProposalCard.tsx"
import { labelOf } from "./components/ScheduleList.tsx"
import { PLUGIN_ID, schedulesAtom, schedulesBadgeAtom } from "./data/atoms.ts"
import { SchedulesPage } from "./pages/SchedulesPage.tsx"
import { schedulesRoute } from "./routes.ts"

/**
 * The palette's schedules, for what I type: New schedule (the line, focused), then Open and Pause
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
        href: schedulesRoute(null, { write: true }),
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
            href: schedulesRoute(entry.name),
          }
          if (entry.here?.on !== true || entry.document === null) return [open]
          return [
            open,
            {
              key: `${PLUGIN_ID}.pause.${entry.name}`,
              title: ScheduleMessages.text("palette.pause", { label }),
              icon: CirclePause,
              keywords: [label, entry.name, "pause"],
              href: schedulesRoute(entry.name, { pause: true }),
            },
          ]
        }),
      ]
    }),
  ),
)

/**
 * The web side of the schedules: one page, `/p/schedules`, and its entry in the menu, its badge
 * the count of « Asks first again » and « Needs my approval ». A schedule opens there by its name
 * (`?name=`), which is also its rule's `editor`. The palette offers New schedule, Open and Pause.
 */
export default defineWebPlugin(SchedulesPlugin, {
  // Claude's proposal shows as a card at once: the person creates it, or opens it, from there.
  toolCards: {
    [daiveToolName(PLUGIN_ID, "propose_schedule")]: {
      card: ProposalCard,
      open: true,
      label: ScheduleMessages.text("tool.proposeSchedule"),
    },
  },
  pages: [{ path: "/", component: SchedulesPage, title: ScheduleMessages.text("page.title") }],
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
