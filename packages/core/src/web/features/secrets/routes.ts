import type { CoreRoute } from "@daive/sdk/web"
import { KeyRound } from "lucide-react"
import { lazy } from "react"
import { SecretsWebMessages } from "./messages.ts"

const SecretsTab = lazy(() => import("./pages/SecretsTab.tsx"))

/** Settings › Secrets. */
export const routes: ReadonlyArray<CoreRoute> = [
  {
    pattern: "/settings/secrets",
    page: SecretsTab,
    title: SecretsWebMessages.text("title"),
    settingsTab: { label: SecretsWebMessages.text("title"), order: 37, icon: KeyRound },
  },
]
