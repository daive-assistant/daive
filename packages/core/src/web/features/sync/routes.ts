import type { CoreRoute } from "@daive/sdk/web"
import { DatabaseZap } from "lucide-react"
import { lazy } from "react"
import { SyncWebMessages } from "./messages.ts"

const DataSourcesTab = lazy(() => import("./pages/DataSourcesTab.tsx"))

/** Settings › Data sources; the sidebar's sync mark leads to it. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/data-sources",
    page: DataSourcesTab,
    title: SyncWebMessages.text("title"),
    settingsTab: { label: SyncWebMessages.text("title"), order: 50, icon: DatabaseZap },
  },
]
