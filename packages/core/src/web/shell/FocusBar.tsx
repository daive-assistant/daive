import { useT } from "@daive/sdk/i18n/react"
import { BrandMark, IconButton } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Search } from "lucide-react"
import { NotificationBell } from "../features/notifications/index.ts"
import { QueuePill } from "../features/runs/index.ts"
import {
  AutomaticWorkHeld,
  QuotaMenu,
  QuotaPill,
  useQuotaReached,
} from "../features/sessions/index.ts"
import { FOCUS, SpacesWebMessages, SpaceTabs } from "../features/spaces/index.ts"
import { ShellMessages } from "../messages.ts"
import { paletteAtom } from "./state.ts"

/**
 * The one bar of the Focus mode, in place of the sidebar: my spaces as tabs, then what concerns
 * them all, the same as in Build, and the corner left to the mode's mark.
 */
export const FocusBar = () => {
  const t = useT(SpacesWebMessages)
  const shell = useT(ShellMessages)
  const openPalette = useAtomSet(paletteAtom)
  const reached = useQuotaReached()
  return (
    <header className="@container flex h-14 shrink-0 items-center gap-3 pr-(--corner-room) pl-3">
      <a
        href={hrefOf(FOCUS)}
        aria-label={t("allSpaces")}
        title={t("allSpaces")}
        className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-focus"
      >
        <BrandMark />
      </a>
      <div className="min-w-0 flex-1">
        <SpaceTabs />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden items-center gap-3 @5xl:flex">
          <QueuePill mode="bar" />
          <AutomaticWorkHeld />
          {reached === null ? null : <QuotaPill reached={reached} />}
        </span>
        <QuotaMenu />
        <IconButton
          size="sm"
          icon={Search}
          label={shell("search")}
          shortcut="Mod+K"
          onClick={() => openPalette("all")}
        />
        <NotificationBell />
      </div>
    </header>
  )
}
