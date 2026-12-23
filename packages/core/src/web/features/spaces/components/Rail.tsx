import {
  isEnded,
  type RunSummary,
  type Space,
  type SpaceView,
  sessionStatusLookOf,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { CountBadge, GroupLabel, RelativeTime } from "@daive/sdk/ui"
import { runMarkOf, StateMark, sessionAtom, sessionMarkOf, useSubjectLook } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Bot, ChevronDown, Layers } from "lucide-react"
import { type ReactNode, useState } from "react"
import { waitingInAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { isLive } from "../model/board.ts"
import { BOARD, BUDDY, type Place, type Side, type Stage, sideOf } from "../model/places.ts"

const Item = ({
  shown,
  onClick,
  children,
}: {
  readonly shown: Side | null
  readonly onClick: () => void
  readonly children: ReactNode
}) => (
  <button
    type="button"
    aria-pressed={shown !== null}
    onClick={onClick}
    className={`flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-focus ${
      shown === null
        ? "text-secondary hover:bg-hover hover:text-primary"
        : "bg-selected text-primary"
    }`}
  >
    {children}
  </button>
)

/** Buddy's state: what its session does, nothing before I open it. */
const BuddyState = ({ session }: { readonly session: string }) => {
  const held = useAtomValue(sessionAtom(session))
  return held == null ? null : (
    <StateMark {...sessionMarkOf(sessionStatusLookOf(held), null)} iconOnly />
  )
}

const RunItem = ({
  run,
  waits,
  shown,
  onOpen,
}: {
  readonly run: RunSummary
  readonly waits: number
  readonly shown: Side | null
  readonly onOpen: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const Icon = useSubjectLook()(run.subject).icon
  const [target] = Object.values(run.targets).flat()
  return (
    <Item shown={shown} onClick={onOpen}>
      <StateMark {...runMarkOf(run)} iconOnly />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 text-body text-primary">
          <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate">
            <TextView text={run.label} />
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-small text-tertiary">
          {target === undefined ? null : (
            <span className="shrink-0 font-mono text-mono-sm">{target.label}</span>
          )}
          <span className="min-w-0 truncate">
            {run.now !== null ? (
              <TextView text={run.now} />
            ) : (
              <RelativeTime at={run.endedAt ?? run.startedAt ?? run.createdAt} />
            )}
          </span>
        </span>
      </span>
      {waits === 0 ? null : (
        <CountBadge count={waits} tone="waiting" label={t("card.waiting", { count: waits })} />
      )}
    </Item>
  )
}

/**
 * What the space holds, always there: Buddy, the list, then what works here, what waits for me
 * first; what ended is folded. A click shows it in the main pane.
 */
export const Rail = ({
  space,
  view,
  stage,
  onShow,
}: {
  readonly space: Space
  readonly view: SpaceView
  readonly stage: Stage
  readonly onShow: (place: Place) => void
}) => {
  const t = useT(SpacesWebMessages)
  const waiting = useAtomValue(waitingInAtom(space.id))
  const [endedOpen, setEndedOpen] = useState(false)
  const waitsOf = (run: string) =>
    waiting.filter(({ place }) => place._tag === "Run" && place.id === run).length
  const live = view.runs
    .filter(isLive)
    .toSorted(
      (a, b) =>
        Number(waitsOf(b.id) > 0) - Number(waitsOf(a.id) > 0) ||
        Number(a.status === "queued") - Number(b.status === "queued") ||
        b.createdAt - a.createdAt,
    )
  const ended = view.runs.filter((run) => isEnded(run.status) && !run.waitingForMe)
  const buddyWaits = waiting.filter(({ place }) => place._tag === "Buddy").length
  const runItem = (run: RunSummary) => {
    const place: Place = { _tag: "Run", id: run.id }
    return (
      <li key={run.id}>
        <RunItem
          run={run}
          waits={waitsOf(run.id)}
          shown={sideOf(stage, place)}
          onOpen={() => onShow(place)}
        />
      </li>
    )
  }
  return (
    <nav aria-label={t("rail")} className="flex h-full min-w-0 flex-col gap-4 overflow-y-auto p-2">
      <div className="flex flex-col gap-0.5">
        <Item shown={sideOf(stage, BUDDY)} onClick={() => onShow(BUDDY)}>
          <Bot aria-hidden className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
            {t("buddy")}
          </span>
          {buddyWaits > 0 ? (
            <CountBadge
              count={buddyWaits}
              tone="waiting"
              label={t("card.waiting", { count: buddyWaits })}
            />
          ) : space.buddy === null ? null : (
            <BuddyState session={space.buddy} />
          )}
        </Item>
        <Item shown={sideOf(stage, BOARD)} onClick={() => onShow(BOARD)}>
          <Layers aria-hidden className="size-4 shrink-0 text-tertiary" />
          <span className="min-w-0 flex-1 truncate text-body">{t("everything")}</span>
          <span className="text-small text-tertiary tabular-nums">{view.total}</span>
        </Item>
      </div>
      <section className="flex flex-col gap-1">
        <GroupLabel className="px-2.5" count={live.length === 0 ? undefined : live.length}>
          {t("atWork")}
        </GroupLabel>
        {live.length === 0 ? (
          <p className="px-2.5 py-1 text-small text-tertiary">{t("atWorkNone")}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">{live.map(runItem)}</ul>
        )}
      </section>
      {ended.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <button
            type="button"
            aria-expanded={endedOpen}
            onClick={() => setEndedOpen(!endedOpen)}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-small text-tertiary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ChevronDown
              aria-hidden
              className={`size-3.5 transition-transform duration-fast ${endedOpen ? "" : "-rotate-90"}`}
            />
            {t("ended", { count: ended.length })}
          </button>
          {endedOpen ? <ul className="flex flex-col gap-0.5">{ended.map(runItem)}</ul> : null}
        </section>
      )}
    </nav>
  )
}
