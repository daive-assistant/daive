import { defineWebPlugin } from "@daive/sdk/web"
import { CalendarClock } from "lucide-react"
import { ScheduleMessages } from "../messages.ts"
import { SchedulesPlugin } from "../shared/plugin.ts"
import { SchedulesPage } from "./pages/SchedulesPage.tsx"

/**
 * The web side of the schedules: one page, `/p/schedules`, and its entry in the menu. A schedule
 * opens there by its name (`?name=`), which is also its rule's `editor`.
 */
export default defineWebPlugin(SchedulesPlugin, {
  pages: [{ path: "/", component: SchedulesPage, title: ScheduleMessages.text("page.title") }],
  navigation: [{ label: ScheduleMessages.text("nav"), icon: CalendarClock, order: 45 }],
})
