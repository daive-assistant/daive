import { whenText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, Section } from "@daive/sdk/ui"
import { Link } from "@daive/sdk/web"
import { CalendarClock, Plus } from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { isOnHere } from "../model/state.ts"
import { schedulesRoute } from "../routes.ts"
import { StateBadge } from "./StateBadge.tsx"
import type { ScheduleWorld } from "./world.ts"

/** The name a schedule shows: its label, else its file's name. */
export const labelOf = (entry: ScheduleEntry): string =>
  entry.document === null || entry.document.label.trim() === "" ? entry.name : entry.document.label

/** One schedule of the list: its label, where it stands, its moment; a link to its pane. */
const ScheduleRow = ({
  entry,
  world,
  onTurnOn,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  readonly onTurnOn: ((entry: ScheduleEntry) => void) | null
}) => {
  const t = useT(ScheduleMessages)
  const state = world.stateOf(entry)
  return (
    <li className="flex min-w-0 items-center gap-3 px-4 py-3">
      <Link
        to={schedulesRoute(entry.name)}
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md"
        data-schedule={entry.name}
      >
        <span className="truncate text-body font-medium text-primary">{labelOf(entry)}</span>
        <span className="truncate text-small text-secondary">
          {entry.document === null ? (
            `schedules/${entry.name}.json`
          ) : (
            <TextView text={whenText(entry.document.when)} />
          )}
        </span>
      </Link>
      <StateBadge state={state} />
      {onTurnOn === null || entry.document === null ? null : (
        <Button size="sm" variant="secondary" onClick={() => onTurnOn(entry)}>
          {t("list.turnOn")}
        </Button>
      )}
    </li>
  )
}

/** A section of the list: its rows in a card. */
const Rows = ({
  entries,
  world,
  onTurnOn,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
  readonly onTurnOn: ((entry: ScheduleEntry) => void) | null
}) => (
  <ul className="flex min-w-0 flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
    {entries.map((entry) => (
      <ScheduleRow key={entry.name} entry={entry} world={world} onTurnOn={onTurnOn} />
    ))}
  </ul>
)

/**
 * The schedules: those on here (« All schedules »), then those this machine does not run (« Not on
 * here »), each with Turn on here. Daive does not know who wrote a file, and does not say it.
 */
export const ScheduleList = ({
  entries,
  world,
  onTurnOn,
  onNew,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
  readonly onTurnOn: (entry: ScheduleEntry) => void
  readonly onNew: () => void
}) => {
  const t = useT(ScheduleMessages)
  if (entries.length === 0) {
    return (
      <EmptyState
        size="section"
        icon={CalendarClock}
        title={t("list.empty")}
        description={t("list.emptyHelp")}
        primary={
          <Button variant="primary" icon={Plus} onClick={onNew}>
            {t("page.new")}
          </Button>
        }
      />
    )
  }
  const onHere = entries.filter(isOnHere)
  const notHere = entries.filter((entry) => !isOnHere(entry))
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <Section title={t("list.all")} count={onHere.length}>
        {onHere.length === 0 ? (
          <p className="text-small text-secondary">{t("list.nothingHere")}</p>
        ) : (
          <Rows entries={onHere} world={world} onTurnOn={null} />
        )}
      </Section>
      {notHere.length === 0 ? null : (
        <Section title={t("list.notHere")} count={notHere.length}>
          <Rows entries={notHere} world={world} onTurnOn={onTurnOn} />
        </Section>
      )}
    </div>
  )
}
