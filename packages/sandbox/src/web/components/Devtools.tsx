import type { DevtoolsHost } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { IconButton, StaysInteractive, TabPanel, Tabs, Tooltip } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FlaskConical, TriangleAlert, Wrench, X } from "lucide-react"
import { faultsAtom } from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import { DEVTOOLS_TABS, type DevtoolsTab } from "../model/panel.ts"
import { FaultsTab } from "./FaultsTab.tsx"
import { PageContextTab } from "./PageContextTab.tsx"
import { SandboxTab } from "./SandboxTab.tsx"
import { SpeedTab } from "./SpeedTab.tsx"
import { useShownTab } from "./useShownTab.ts"
import { WorldTab } from "./WorldTab.tsx"

/** The button's id: closing the panel gives it the focus back. */
const BUTTON = "daive-devtools-button"
const PANEL = "daive-devtools"

const useFaults = (): number => {
  const faults = useAtomValue(faultsAtom)
  return AsyncResult.isSuccess(faults) ? faults.value.length : 0
}

/**
 * The Devtools of the sandbox, in the two parts the shell places: a round button in the rail on the
 * right, that carries a badge while a fault holds (its count and a triangle, not a color alone);
 * and the panel it unfolds beside the page, with its tabs "World", "Page context", "Faults",
 * "Sandbox" and "Speed" (the last one shown is remembered in the browser). A modal dialog of the
 * page leaves both usable (`StaysInteractive`). Its default export is the lazy chunk the web shell
 * loads, with what it hands it (`DevtoolsHost`).
 */
const Devtools = (host: DevtoolsHost) =>
  host.part === "button" ? <DevtoolsButton {...host} /> : <DevtoolsPanel {...host} />

const DevtoolsButton = ({ open, onToggle }: DevtoolsHost) => {
  const t = useT(DevtoolsWebMessages)
  const active = useFaults()
  const label = active > 0 ? t("openWithFaults", { count: active }) : t("open")
  return (
    <StaysInteractive className="relative z-[55]">
      <Tooltip side="left" content={label}>
        <button
          id={BUTTON}
          type="button"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? PANEL : undefined}
          onClick={onToggle}
          className="flex size-11 items-center justify-center rounded-full bg-linear-to-br from-brand-from to-brand-to text-primary-fg shadow-md ring-2 ring-canvas transition-transform duration-base ease-out hover:scale-110 focus-visible:outline-2 focus-visible:outline-focus active:scale-90 aria-expanded:ring-focus"
        >
          <Wrench aria-hidden className="size-5" />
        </button>
      </Tooltip>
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
  )
}

const DevtoolsPanel = (host: DevtoolsHost) => {
  const t = useT(DevtoolsWebMessages)
  const [shown, show] = useShownTab()
  const active = useFaults()
  const close = () => {
    host.onToggle()
    document.getElementById(BUTTON)?.focus()
  }
  const labels: Readonly<Record<DevtoolsTab, string>> = {
    world: t("tabWorld"),
    pageContext: t("tabPageContext"),
    faults: t("tabFaults"),
    sandbox: t("tabSandbox"),
    speed: t("tabSpeed"),
  }
  return (
    <StaysInteractive
      as="aside"
      id={PANEL}
      aria-label={t("title")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) close()
      }}
      className="relative z-[55] flex h-full flex-col overflow-clip rounded-2xl bg-raised shadow-sm ring-1 ring-default"
    >
      <header className="flex shrink-0 items-center gap-3 border-subtle border-b px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-waiting-soft text-primary">
          <FlaskConical aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="truncate font-semibold text-body text-primary">{t("title")}</h2>
          <p className="truncate text-secondary text-small">{t("subtitle")}</p>
        </div>
        <IconButton icon={X} label={t("close")} variant="ghost" size="sm" onClick={close} />
      </header>
      <Tabs
        value={shown}
        onChange={(value) => show(value as DevtoolsTab)}
        items={DEVTOOLS_TABS.map((tab) => ({
          value: tab,
          label: labels[tab],
          ...(tab === "faults" && active > 0
            ? {
                badge: <FaultsBadge count={active} label={t("faultsBadge", { count: active })} />,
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
