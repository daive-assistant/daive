import { isPaused, type Session } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import { type Contributed, PluginBoundary, type SessionPanel } from "@daive/sdk/web"
import { Activity, Bot, CircleCheck, CircleX, LoaderCircle, PanelRightClose } from "lucide-react"
import type { ReactNode } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import { subagentsOf, toolsUsedOf, usageOf } from "../../model/activityModel.ts"
import { type Item, runningCallOf } from "../../model/conversationModel.ts"
import { lookOf } from "../../model/toolLooks.ts"
import { TOOL_ICONS } from "../conversation/ToolCard.tsx"
import { ContextGauge } from "./ContextGauge.tsx"

/** A section of the panel: an uppercase 11 px title, then what it holds. */
const PanelSection = ({
  title,
  children,
}: {
  readonly title: ReactNode
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-2">
    <h3 className="text-caption font-medium tracking-wider text-tertiary uppercase">{title}</h3>
    {children}
  </section>
)

/**
 * The Activity panel of a session: what runs now (a card that leads
 * to it in the conversation), the plugins' panels, the tools it used and what its answers cost
 * and took. Its header hides it; the turns bar shows it again. Client side only.
 */
export const ActivityPanel = ({
  session,
  items,
  panels,
  onReveal,
  onHide,
}: {
  readonly session: Session
  readonly items: ReadonlyArray<Item>
  readonly panels: ReadonlyArray<Contributed<SessionPanel>>
  /** Shows the item `seq` in the conversation. */
  readonly onReveal: (seq: number) => void
  readonly onHide: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const f = useFormatters()
  const underWay = session.status === "running" || session.status === "waiting"
  // Its process closed while it waits for Claude's limit: no call runs.
  const running = underWay && !isPaused(session) ? runningCallOf(items, true) : null
  const look =
    running === null ? null : lookOf(running.use.tool, running.use.input, null, session.cwd)
  const tools = toolsUsedOf(items)
  const subagents = subagentsOf(items)
  const usage = usageOf(items)
  const RunningIcon = look === null ? null : TOOL_ICONS[look.kind]
  const count = running === null ? 0 : 1
  return (
    <aside
      aria-label={t("activity")}
      className="flex h-full w-80 shrink-0 flex-col border-l border-subtle bg-sunken/40"
    >
      {/* The turns bar's height: both lines of the frame's top meet. */}
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <Activity aria-hidden className="size-4 text-accent" />
        <h2 className="text-body font-semibold text-primary">{t("activity")}</h2>
        {count === 0 ? null : (
          <span className="inline-flex items-center gap-1 rounded-full bg-working-soft px-2 py-0.5 text-caption font-medium text-working">
            <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
            {count}
          </span>
        )}
        <IconButton
          size="sm"
          icon={PanelRightClose}
          label={t("activityHide")}
          className="ml-auto"
          onClick={onHide}
        />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        <PanelSection title={t("activityRunning")}>
          {running !== null && look !== null && RunningIcon !== null ? (
            <button
              type="button"
              title={t("activityReveal")}
              onClick={() => onReveal(running.seq)}
              className="flex min-w-0 items-center gap-2 rounded-lg border border-default bg-raised px-2.5 py-2 text-left text-small text-primary transition-colors hover:border-working-line hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
            >
              <LoaderCircle
                aria-hidden
                className="size-3.5 shrink-0 animate-spin text-working-dot motion-reduce:animate-none"
              />
              <span className="shrink-0">{t(look.verb)}</span>
              <span className="min-w-0 truncate font-mono text-mono-sm">{look.subject}</span>
            </button>
          ) : (
            <p className="text-small text-secondary">
              {session.pending.length > 0
                ? t("activityAwaiting")
                : isPaused(session)
                  ? t("activityPaused")
                  : session.status === "running"
                    ? t("activityThinking")
                    : t("activityNothing")}
            </p>
          )}
        </PanelSection>
        {panels.map(({ plugin, value: panel }) => (
          <PanelSection key={`${plugin}:${panel.id}`} title={text(panel.title)}>
            <PluginBoundary plugin={plugin}>
              <panel.component session={session} />
            </PluginBoundary>
          </PanelSection>
        ))}
        {subagents.length === 0 ? null : (
          <PanelSection title={t("activitySubagents")}>
            <ul className="flex flex-col gap-1">
              {subagents.map((one) => {
                const Icon =
                  one.state === "running"
                    ? LoaderCircle
                    : one.state === "failed"
                      ? CircleX
                      : CircleCheck
                return (
                  <li key={one.seq}>
                    <button
                      type="button"
                      title={t("activityReveal")}
                      onClick={() => onReveal(one.seq)}
                      className="flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-left text-small text-primary hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <Bot aria-hidden className="size-3.5 shrink-0 text-working-dot" />
                      <span className="min-w-0 flex-1 truncate">{one.description}</span>
                      <Icon
                        aria-hidden
                        className={`size-3.5 shrink-0 ${
                          one.state === "running"
                            ? "animate-spin text-working-dot motion-reduce:animate-none"
                            : one.state === "failed"
                              ? "text-danger-dot"
                              : "text-success-dot"
                        }`}
                      />
                      <span className="sr-only">
                        {one.state === "running"
                          ? t("toolRunning")
                          : one.state === "failed"
                            ? t("toolFailed")
                            : t("toolDone")}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </PanelSection>
        )}
        {tools.length === 0 ? null : (
          <PanelSection title={t("activityTools")}>
            <ul className="flex flex-wrap gap-1.5">
              {tools.map(({ tool, count: calls }) => {
                const Icon = TOOL_ICONS[lookOf(tool, {}, null, session.cwd).kind]
                return (
                  <li
                    key={tool}
                    title={t("activityCalls", { count: calls })}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-raised px-1.5 py-0.5 text-small ring-1 ring-default"
                  >
                    <Icon aria-hidden className="size-3 shrink-0 text-working-dot" />
                    <span className="truncate font-mono text-primary">{tool}</span>
                    <span className="text-tertiary tabular-nums">{calls}</span>
                  </li>
                )
              })}
            </ul>
          </PanelSection>
        )}
        <PanelSection title={t("activityUsage")}>
          <ContextGauge context={session.context} />
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-small">
            <dt className="text-secondary">{t("usageCost")}</dt>
            <dd className="text-right text-primary tabular-nums">{f.usd(session.costUsd)}</dd>
            <dt className="text-secondary">{t("usageTime")}</dt>
            <dd className="text-right text-primary tabular-nums">
              {usage.answerMs === null
                ? underWay
                  ? t("usageUnderWay")
                  : "—"
                : underWay
                  ? `${f.duration(usage.answerMs)} · ${t("usageUnderWay")}`
                  : f.duration(usage.answerMs)}
            </dd>
            <dt className="text-secondary">{t("usageAnswers")}</dt>
            <dd className="text-right text-primary tabular-nums">{usage.answers}</dd>
          </dl>
        </PanelSection>
      </div>
    </aside>
  )
}
