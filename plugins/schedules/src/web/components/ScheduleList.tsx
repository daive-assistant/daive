import { whenText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, SearchField, Section } from "@daive/sdk/ui"
import { Link } from "@daive/sdk/web"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { foldName } from "../../shared/sentence.ts"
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
  selected,
  onTurnOn,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  readonly selected: boolean
  readonly onTurnOn: ((entry: ScheduleEntry) => void) | null
}) => {
  const t = useT(ScheduleMessages)
  const state = world.stateOf(entry)
  return (
    <li
      aria-current={selected ? "true" : undefined}
      className={`flex min-w-0 items-center gap-3 px-4 py-3 ${selected ? "bg-selected" : ""}`}
    >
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
  selected,
  onTurnOn,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
  readonly selected: string | null
  readonly onTurnOn: ((entry: ScheduleEntry) => void) | null
}) => (
  <ul className="flex min-w-0 flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
    {entries.map((entry) => (
      <ScheduleRow
        key={entry.name}
        entry={entry}
        world={world}
        selected={selected === entry.name}
        onTurnOn={onTurnOn}
      />
    ))}
  </ul>
)

/**
 * Whether `entry` holds `query`, case, dashes and spaces aside: in its label, its action (its
 * name or its label in the catalog) or its folder.
 */
export const matchesQuery = (
  entry: ScheduleEntry,
  query: string,
  words: (entry: ScheduleEntry) => ReadonlyArray<string>,
): boolean => {
  const wanted = foldName(query)
  if (wanted === "") return true
  return [labelOf(entry), entry.name, ...words(entry)].some((one) => foldName(one).includes(wanted))
}

/** The order of the list: those on here, then those not, as the keyboard walks them. */
export const listOrderOf = (
  entries: ReadonlyArray<ScheduleEntry>,
): ReadonlyArray<ScheduleEntry> => [
  ...entries.filter(isOnHere),
  ...entries.filter((entry) => !isOnHere(entry)),
]

/** What the filter reads of a schedule besides its label: its action and its folder, in words. */
export const useScheduleWords = (world: ScheduleWorld) => {
  const text = useText()
  return (entry: ScheduleEntry): ReadonlyArray<string> => {
    const document = entry.document
    if (document === null) return []
    const launchable = world.launchableOf(document.action)
    return [
      document.action,
      ...(launchable == null ? [] : [text(launchable.label)]),
      ...(document.workspace === undefined
        ? []
        : [document.workspace.name, document.workspace.repo ?? ""]),
      world.contextOf(entry).workspace?.name ?? "",
    ]
  }
}

/**
 * The schedules: those on here (« All schedules »), then those this machine does not run (« Not on
 * here »), each with Turn on here. Daive does not know who wrote a file, and does not say it. The
 * filter (`/`) keeps those whose label, action or folder holds what I type.
 */
export const ScheduleList = ({
  entries,
  world,
  query,
  onQuery,
  selected,
  onTurnOn,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
  readonly query: string
  readonly onQuery: (query: string) => void
  /** The schedule the keyboard is on. */
  readonly selected: string | null
  readonly onTurnOn: (entry: ScheduleEntry) => void
}) => {
  const t = useT(ScheduleMessages)
  const words = useScheduleWords(world)
  const shown = entries.filter((entry) => matchesQuery(entry, query, words))
  const onHere = shown.filter(isOnHere)
  const notHere = shown.filter((entry) => !isOnHere(entry))
  const allOnHere = entries.filter(isOnHere).length
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <SearchField
        value={query}
        onChange={onQuery}
        placeholder={t("list.filter")}
        aria-label={t("list.filterLabel")}
        pageSearch
        size="sm"
      />
      {shown.length === 0 ? (
        <p className="text-small text-secondary">{t("list.noMatch", { query })}</p>
      ) : (
        <>
          <Section title={t("list.all")} count={onHere.length}>
            {onHere.length === 0 ? (
              <p className="text-small text-secondary">
                {allOnHere === 0 ? t("list.nothingHere") : t("list.noMatch", { query })}
              </p>
            ) : (
              <Rows entries={onHere} world={world} selected={selected} onTurnOn={null} />
            )}
          </Section>
          {notHere.length === 0 ? null : (
            <Section title={t("list.notHere")} count={notHere.length}>
              <Rows entries={notHere} world={world} selected={selected} onTurnOn={onTurnOn} />
            </Section>
          )}
        </>
      )}
    </div>
  )
}
