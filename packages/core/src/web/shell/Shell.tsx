import { useT } from "@daive/sdk/i18n/react"
import { ShellMessages } from "../messages.ts"
import { Router } from "../router/Router.tsx"
import { Header } from "./Header.tsx"
import { ReconnectBanner } from "./ReconnectBanner.tsx"
import { SandboxBanner } from "./SandboxBanner.tsx"
import { Sidebar } from "./Sidebar.tsx"

/**
 * The frame of the app: the sandbox line on top, the sidebar on the canvas, the header above the
 * page, the page in a card beside it, the connection banner over it.
 */
export const Shell = () => {
  const t = useT(ShellMessages)
  return (
    <div className="flex h-full flex-col bg-canvas">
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
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col pr-2 pb-2">
          <Header />
          <div className="flex min-h-0 flex-1 flex-col overflow-clip rounded-2xl bg-surface shadow-sm ring-1 ring-default">
            <ReconnectBanner />
            <main id="main" tabIndex={-1} className="relative min-h-0 flex-1 outline-hidden">
              <Router />
            </main>
          </div>
        </div>
      </div>
    </div>
  )
}
