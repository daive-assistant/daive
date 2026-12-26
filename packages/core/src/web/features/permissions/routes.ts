import type { CoreRoute } from "@daive/sdk/web"
import { ShieldCheck } from "lucide-react"
import { lazy } from "react"
import { PermissionsWebMessages } from "./messages.ts"

const PermissionsTab = lazy(() => import("./pages/PermissionsTab.tsx"))

/** Settings › Permissions. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/permissions",
    page: PermissionsTab,
    title: PermissionsWebMessages.text("title"),
    settingsTab: { label: PermissionsWebMessages.text("title"), order: 25, icon: ShieldCheck },
  },
]
