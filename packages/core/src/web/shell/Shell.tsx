import { useT } from "@daive/sdk/i18n/react"
import { Toaster, useMediaQuery } from "@daive/sdk/ui"
import { usePath } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { DeskOverlay, DeskSignals } from "../features/desk/index.ts"
import { NoticeEffects } from "../features/notifications/index.ts"
import { VaultBand } from "../features/secrets/index.ts"
import { ModeSwitch, modeOf, SpaceFormHost, SpacePeek } from "../features/spaces/index.ts"
import { PresenceReporter } from "../features/sync/index.ts"
import { ShellMessages } from "../messages.ts"
import { Palette } from "../palette/Palette.tsx"
import { DevtoolsMount } from "../plugins/DevtoolsMount.tsx"
import { PluginBackgrounds } from "../plugins/PluginBackgrounds.tsx"
import { ReloadToasts } from "../plugins/ReloadToasts.tsx"
import { RestartDialog } from "../plugins/RestartDialog.tsx"
import { Router } from "../router/Router.tsx"
import { CoreShortcuts } from "../shortcuts/CoreShortcuts.tsx"
import { BackToDesk } from "./BackToDesk.tsx"
import { FocusBar } from "./FocusBar.tsx"
import { Footer } from "./Footer.tsx"
import { PluginOverlays } from "./PluginOverlays.tsx"
import { ReconnectBanner } from "./ReconnectBanner.tsx"
import { SandboxBanner } from "./SandboxBanner.tsx"
import { Sidebar } from "./Sidebar.tsx"
import { sidebarCollapsedAtom } from "./state.ts"
import { WIDE } from "./useWide.ts"

/**
 * The frame of the app: the sandbox line on top, the sidebar on the canvas, the page in a card
 * floating beside it (radius 16, a soft shadow and a hairline ring), the connection banner and the
 * vault's band over it, the toasts in its corner, the plugins' controls under it, the way back to
 * the desk on the page it opened, and in the top right corner the mark of the mode, which
 * switches it. Once for the app: the palette, the core's shortcuts and their sheet, the plugins'
 * overlays, what the plugins keep up in the background, the toasts of the plugins reloaded and
 * "Restart Daive?", the desk's hourglass in the tab's icon and the desk over the page, and in the
 * sandbox its Devtools (outside `<main>`), whose button is left of that mark.
 *
 * In the Focus mode (`modeOf`) one bar takes the place of the sidebar, over the
 * whole width: the spaces, and what concerns them all. The rest stays, the page included.
 *
 * What floats in the corner covers nothing: `--corner-room` is the width it takes there, kept free
 * by the bar in Focus and by the page's own header in Build (`--page-corner`, read by the
 * `page-corner-*` utility); `--corner-top` centers it on that bar or that header.
 */
export const Shell = () => {
  const t = useT(ShellMessages)
  const wide = useMediaQuery(WIDE)
  const collapsed = useAtomValue(sidebarCollapsedAtom)
  // With the rail, the panel is wide: the pages that stop at a width center in it (`Page`).
  const focus = modeOf(usePath()) === "focus"
  const rail = focus || (wide && collapsed)
  return (
    <div className="flex h-full flex-col bg-canvas" data-nav={rail ? "rail" : "full"}>
      {/* A button, not a link: the hash belongs to the router. */}
      <button
        type="button"
        onClick={() => document.getElementById("main")?.focus()}
        className="sr-only z-50 rounded-md bg-surface px-3 py-2 text-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </button>
      <SandboxBanner />
      <div className="flex min-h-0 flex-1">
        {focus ? null : <Sidebar />}
        <div
          className={`relative flex min-w-0 flex-1 flex-col pr-2 pb-2 [--corner-room:3.75rem] has-[[data-devtools]]:[--corner-room:7rem] ${focus ? "pl-2 [--corner-top:0.375rem]" : "pt-2 [--corner-top:0.75rem] [--page-corner:var(--corner-room)]"}`}
        >
          {focus ? <FocusBar /> : null}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-clip rounded-2xl bg-surface shadow-sm ring-1 ring-default">
              <ReconnectBanner />
              <VaultBand />
              <main id="main" tabIndex={-1} className="relative min-h-0 flex-1 outline-hidden">
                <Router />
              </main>
            </div>
            <BackToDesk />
            <Toaster contained />
          </div>
          <Footer />
          <DevtoolsMount />
          <ModeSwitch />
        </div>
      </div>
      <Palette />
      <CoreShortcuts />
      <PluginOverlays />
      <PluginBackgrounds />
      <NoticeEffects />
      <ReloadToasts />
      <RestartDialog />
      <DeskSignals />
      <DeskOverlay />
      <SpaceFormHost />
      {focus ? <SpacePeek /> : null}
      <PresenceReporter />
    </div>
  )
}
