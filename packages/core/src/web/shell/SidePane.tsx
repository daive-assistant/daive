import { useT } from "@daive/sdk/i18n/react"
import { SplitPane } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { type ReactNode, useState } from "react"
import { DavePanel } from "../features/dave/index.ts"
import { ShellMessages } from "../messages.ts"
import { DevtoolsMount, useHasDevtools } from "../plugins/DevtoolsMount.tsx"
import { sidePanelAtom } from "./state.ts"
import { useSidePanel } from "./useSidePanel.ts"

/** Narrower than this, what unfolds covers the page instead of squeezing it. */
const COVER_BELOW = 900

/**
 * The page and, beside it, what I unfolded from the rail on the right: Dave, or the sandbox's
 * Devtools. Each keeps the width I gave it; the page is never mounted again as they come and go.
 */
export const SidePane = ({
  underBar,
  children,
}: {
  /** The bar of the Focus mode is over it: no room left above the cards. */
  readonly underBar: boolean
  readonly children: ReactNode
}) => {
  const t = useT(ShellMessages)
  const kept = useAtomValue(sidePanelAtom)
  const hasDevtools = useHasDevtools()
  const toggle = useSidePanel()
  // Kept open from another Daive, whose interface had Devtools: nothing to show here.
  const panel = kept === "devtools" && !hasDevtools ? null : kept
  // Unfolded since the last load: the focus goes in it, never as the page loads.
  const [first] = useState(panel)
  return (
    <SplitPane
      id="shell"
      cover={COVER_BELOW}
      className="flex-1"
      panes={[
        { id: "page", min: 560, default: "fill", children },
        {
          id: panel ?? "folded",
          min: 340,
          max: 960,
          default: 440,
          label: panel === "devtools" ? t("devtools") : t("dave"),
          collapsed: panel === null ? 0 : undefined,
          children:
            panel === null ? null : (
              // Room for the shadow and the line around the card, which the pane would cut.
              <div className={`h-full bg-canvas pr-px pb-2 pl-2 ${underBar ? "pt-px" : "pt-2"}`}>
                {panel === "dave" ? (
                  <DavePanel focus={first !== "dave"} onClose={toggle.dave} />
                ) : (
                  <DevtoolsMount part="panel" open onToggle={toggle.devtools} />
                )}
              </div>
            ),
        },
      ]}
    />
  )
}
