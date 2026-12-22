import type { RunSummary } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { List, Section } from "@daive/sdk/ui"
import { navigate, useLaunch } from "@daive/sdk/web"
import { ScheduleMessages } from "../../messages.ts"
import { editRoute, pauseRoute } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { matchesQuery } from "../model/label.ts"
import { isOnHere } from "../model/state.ts"
import { ScheduleRow } from "./ScheduleRow.tsx"
import type { ScheduleWorld } from "./world.ts"

/** What the search reads of a schedule besides its label: its action and its folder, in words. */
const useWords = (world: ScheduleWorld) => {
  const text = useText()
  return (entry: ScheduleEntry): ReadonlyArray<string> => {
    const { document } = entry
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
 * The schedules: those on here (« My schedules »), then those this machine does not run (« Not on
 * here »). Daive does not know who wrote a file, and does not say it. `j` `k` walk the rows, `↵`
 * opens one, `e` `r` `p` edit, run now and pause it.
 */
export const ScheduleList = ({
  entries,
  world,
  query,
  lastRuns,
}: {
  readonly entries: ReadonlyArray<ScheduleEntry>
  readonly world: ScheduleWorld
  readonly query: string
  readonly lastRuns: ReadonlyMap<string, RunSummary>
}) => {
  const t = useT(ScheduleMessages)
  const words = useWords(world)
  const launch = useLaunch()
  const shown = entries.filter((entry) => matchesQuery(entry, query, words(entry)))
  const onHere = shown.filter(isOnHere)
  const notHere = shown.filter((entry) => !isOnHere(entry))
  if (shown.length === 0) {
    return <p className="text-body text-secondary">{t("list.noMatch", { query })}</p>
  }
  const onKey = (event: { readonly key: string }, entry: ScheduleEntry): boolean => {
    if (event.key === "e" && entry.document !== null) navigate(editRoute(entry.name))
    else if (event.key === "p" && entry.document !== null && isOnHere(entry)) {
      navigate(pauseRoute(entry.name))
    } else if (event.key === "r") {
      const input = world.launchInputOf(entry)
      if (input === null) return false
      launch(input)
    } else return false
    return true
  }
  const list = (label: string, items: ReadonlyArray<ScheduleEntry>) => (
    <List
      aria-label={label}
      items={items}
      getKey={(entry) => entry.name}
      onKey={(event, entry) =>
        event.metaKey || event.ctrlKey || event.altKey ? false : onKey(event, entry)
      }
      renderRow={(entry) => (
        <ScheduleRow entry={entry} world={world} lastRun={lastRuns.get(entry.name)} />
      )}
    />
  )
  return (
    <div className="flex min-w-0 flex-col gap-10">
      <Section title={t("list.all")} count={onHere.length}>
        {onHere.length === 0 ? (
          <p className="text-body text-secondary">
            {entries.some(isOnHere) ? t("list.noMatch", { query }) : t("list.nothingHere")}
          </p>
        ) : (
          list(t("list.all"), onHere)
        )}
      </Section>
      {notHere.length === 0 ? null : (
        <Section
          title={t("list.notHere")}
          count={notHere.length}
          description={t("list.notHereHelp")}
        >
          {list(t("list.notHere"), notHere)}
        </Section>
      )}
    </div>
  )
}
