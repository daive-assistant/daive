import type { DevtoolsHost } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { IconButton, StaysInteractive, TabPanel, Tabs } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FlaskConical, Maximize2, Minimize2, TriangleAlert, Wrench, X } from "lucide-react"
import { useRef } from "react"
import { faultsAtom } from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import { DEVTOOLS_TABS, type DevtoolsTab } from "../model/panel.ts"
import { FaultsTab } from "./FaultsTab.tsx"
import { PageContextTab } from "./PageContextTab.tsx"
import { SandboxTab } from "./SandboxTab.tsx"
import { SpeedTab } from "./SpeedTab.tsx"
import { usePanel } from "./usePanel.ts"
import { WorldTab } from "./WorldTab.tsx"

/**
 * The Devtools of the sandbox: a button in the bottom right corner, above the footer bar, that
 * carries a badge while a fault holds (its count and a triangle, not a color alone); and the panel
 * it opens, non-modal (the page stays usable beside it, and a modal dialog of the page leaves both
 * usable: `StaysInteractive`), in two sizes, its tabs "World", "Page context", "Faults",
 * "Sandbox" and "Speed". Open or not, its tab and its size are remembered in the browser. Its default export
 * is the lazy chunk the web shell loads, with what it hands it (`DevtoolsHost`).
 */
const Devtools = (host: DevtoolsHost) => {
  const t = useT(DevtoolsWebMessages)
  const [panel, change] = usePanel()
  const button = useRef<HTMLButtonElement & HTMLAnchorElement>(null)
  const faults = useAtomValue(faultsAtom)
  const active = AsyncResult.isSuccess(faults) ? faults.value.length : 0
  const close = () => {
    change({ open: false })
    button.current?.focus()
  }
  const labels: Readonly<Record<DevtoolsTab, string>> = {
    world: t("tabWorld"),
    pageContext: t("tabPageContext"),
    faults: t("tabFaults"),
    sandbox: t("tabSandbox"),
    speed: t("tabSpeed"),
  }
  const large = panel.size === "large"
  return (
    <>
      <StaysInteractive className="fixed right-4 bottom-14 z-[55] rounded-lg bg-raised shadow-md">
        <IconButton
          ref={button}
          icon={Wrench}
          label={active > 0 ? t("openWithFaults", { count: active }) : t("open")}
          variant="secondary"
          size="lg"
          aria-expanded={panel.open}
          aria-controls={panel.open ? "daive-devtools" : undefined}
          onClick={() => change({ open: !panel.open })}
        />
        {active > 0 ? (
          <span
            aria-hidden
            className="-top-1.5 -right-1.5 pointer-events-none absolute flex items-center gap-0.5 rounded-full bg-danger px-1.5 py-px font-semibold text-caption text-on-danger"
          >
            <TriangleAlert className="size-3" />
            {active}
          </span>
        ) : null}
      </StaysInteractive>
      {panel.open ? (
        <StaysInteractive
          as="aside"
          id="daive-devtools"
          aria-label={t("title")}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented) close()
          }}
          className={[
            "fixed right-4 bottom-28 z-[55] flex flex-col overflow-hidden rounded-2xl border border-default bg-raised shadow-lg",
            large
              ? "top-4 w-[min(44rem,calc(100%-2rem))]"
              : "h-[min(36rem,calc(100%-9rem))] w-[min(28rem,calc(100%-2rem))]",
          ].join(" ")}
        >
          <header className="flex shrink-0 items-center gap-3 border-subtle border-b px-4 py-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-waiting-soft text-primary">
              <FlaskConical aria-hidden className="size-4" />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <h2 className="truncate font-semibold text-body text-primary">{t("title")}</h2>
              <p className="truncate text-secondary text-small">{t("subtitle")}</p>
            </div>
            <IconButton
              icon={large ? Minimize2 : Maximize2}
              label={large ? t("shrink") : t("enlarge")}
              variant="ghost"
              size="sm"
              onClick={() => change({ size: large ? "compact" : "large" })}
            />
            <IconButton icon={X} label={t("close")} variant="ghost" size="sm" onClick={close} />
          </header>
          <Tabs
            value={panel.tab}
            onChange={(value) => change({ tab: value as DevtoolsTab })}
            items={DEVTOOLS_TABS.map((tab) => ({
              value: tab,
              label: labels[tab],
              ...(tab === "faults" && active > 0
                ? {
                    badge: (
                      <FaultsBadge count={active} label={t("faultsBadge", { count: active })} />
                    ),
                  }
                : {}),
            }))}
            aria-label={t("tabs")}
            className="min-h-0 flex-1 gap-0 px-4 pt-1"
          >
            {DEVTOOLS_TABS.map((tab) => (
              <TabPanel key={tab} value={tab} className="-mx-4 min-h-0 overflow-y-auto px-4 py-4">
                {tab === "world" ? (
                  <WorldTab />
                ) : tab === "pageContext" ? (
                  <PageContextTab />
                ) : tab === "faults" ? (
                  <FaultsTab />
                ) : tab === "speed" ? (
                  <SpeedTab />
                ) : (
                  <SandboxTab host={host} />
                )}
              </TabPanel>
            ))}
          </Tabs>
        </StaysInteractive>
      ) : null}
    </>
  )
}

/** The count of the faults on the tab "Faults", with its triangle and its words. */
const FaultsBadge = ({ count, label }: { readonly count: number; readonly label: string }) => (
  <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-danger-soft px-1.5 text-caption text-danger">
    <TriangleAlert aria-hidden className="size-3" />
    <span aria-hidden>{count}</span>
    <span className="sr-only">{label}</span>
  </span>
)

export default Devtools
