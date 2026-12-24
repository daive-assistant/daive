import { useT } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { DaveButton } from "../features/dave/index.ts"
import { ActiveSessionsMenu, QuotaMenu } from "../features/sessions/index.ts"
import { ModeSwitch } from "../features/spaces/index.ts"
import { ShellMessages } from "../messages.ts"
import { DevtoolsMount } from "../plugins/DevtoolsMount.tsx"
import { sidePanelAtom } from "./state.ts"
import { useSidePanel } from "./useSidePanel.ts"

/**
 * The rail on the right, in both modes: on top the mark of the mode, Dave and, in the sandbox, its
 * Devtools, which unfold beside the page (`SidePane`); at the foot my
 * active sessions, then my Claude quotas.
 */
export const SideRail = () => {
  const t = useT(ShellMessages)
  const panel = useAtomValue(sidePanelAtom)
  const toggle = useSidePanel()
  return (
    <aside
      aria-label={t("tools")}
      className="flex w-[60px] shrink-0 flex-col items-center justify-between gap-3 bg-canvas py-3"
    >
      <div className="flex flex-col items-center gap-3">
        <ModeSwitch />
        <DaveButton open={panel === "dave"} onToggle={toggle.dave} />
        <DevtoolsMount part="button" open={panel === "devtools"} onToggle={toggle.devtools} />
      </div>
      <div className="flex flex-col items-center gap-3">
        <ActiveSessionsMenu />
        <QuotaMenu />
      </div>
    </aside>
  )
}
