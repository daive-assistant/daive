import { pageField, type RunSummary } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  CountBadge,
  EmptyState,
  FilterButton,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
} from "@daive/sdk/ui"
import { hrefOf, loadableOf, usePageContext, useRouteQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Plus, Repeat, SearchX } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import type { LoopEntry } from "../../shared/rpcs.ts"
import { KeptLoopRow } from "../components/KeptLoopRow.tsx"
import { LoopRunRow } from "../components/LoopRunRow.tsx"
import { loopHeadsAtom, loopRunsAtom, loopsAtom } from "../data/atoms.ts"
import {
  groupOf,
  LIST_CODEC,
  type LoopRow,
  type RunGroup,
  rowsOf,
  SHOWS,
  type Show,
  searchLoops,
  searchRows,
} from "../model/list.ts"
import { newRoute } from "../routes.ts"

/** The finished loops shown, and how many more each time. */
const FINISHED_PAGE = 10
/** Under this many loops in all, the list is read at a glance: no search, no filters. */
const FILTERED_FROM = 6

const Group = ({
  title,
  count,
  waiting = false,
  children,
}: {
  readonly title: string
  readonly count: number
  readonly waiting?: boolean
  readonly children: ReactNode
}) => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="flex items-center gap-2 text-heading font-semibold text-primary">
        {title}
        <CountBadge count={count} tone={waiting ? "waiting" : "neutral"} label={title} />
      </h2>
      {children}
    </section>
  )
}

const RunRows = ({ rows }: { readonly rows: ReadonlyArray<LoopRow> }) => (
  <ul className="flex flex-col gap-2">
    {rows.map((row) => (
      <LoopRunRow key={row.run.id} row={row} />
    ))}
  </ul>
)

const NewLoop = () => {
  const t = useT(LoopsMessages)
  return (
    <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
      {t("page.new")}
    </Button>
  )
}

const LoopList = ({
  runs,
  loops,
}: {
  readonly runs: ReadonlyArray<RunSummary>
  readonly loops: ReadonlyArray<LoopEntry>
}) => {
  const t = useT(LoopsMessages)
  const heads = useAtomValue(loopHeadsAtom)
  const [query, update] = useRouteQuery(LIST_CODEC)
  const [finishedShown, setFinishedShown] = useState(FINISHED_PAGE)
  const rows = searchRows(
    rowsOf(runs, AsyncResult.isSuccess(heads) ? heads.value : []),
    query.search,
  )
  const kept = searchLoops(loops, query.search)
  const inGroup = (group: RunGroup) => rows.filter(({ run }) => groupOf(run) === group)
  const waiting = inGroup("waiting")
  const working = inGroup("working")
  const finished = inGroup("finished")
  const counts: Readonly<Record<Show, number>> = {
    all: rows.length + kept.length,
    waiting: waiting.length,
    working: working.length,
    kept: kept.length,
    finished: finished.length,
  }
  const shows = (group: Show) => counts[group] > 0 && (query.show === "all" || query.show === group)
  const filtered = query.show !== "all" || query.search !== ""
  const left = finished.length - finishedShown
  return (
    <div className="flex flex-col gap-6">
      {runs.length + loops.length < FILTERED_FROM && !filtered ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            pageSearch
            value={query.search}
            placeholder={t("page.search")}
            onChange={(search) => update((now) => ({ ...now, search }))}
            className="w-full max-w-72"
          />
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add a border and a legend */}
          <div role="group" aria-label={t("filter.label")} className="flex flex-wrap gap-2">
            {SHOWS.map((show) => (
              <FilterButton
                key={show}
                label={show === "all" ? t("filter.all") : t(`group.${show}`)}
                count={counts[show]}
                active={query.show === show}
                onClick={() => update((now) => ({ ...now, show }))}
              />
            ))}
          </div>
        </div>
      )}
      {counts[query.show] === 0 ? (
        <EmptyState
          icon={SearchX}
          title={t("page.noMatch")}
          description={t("page.noMatchHelp")}
          primary={
            <Button onClick={() => update(() => ({ show: "all", search: "" }))}>
              {t("page.showAll")}
            </Button>
          }
        />
      ) : null}
      {shows("waiting") ? (
        <Group title={t("group.waiting")} count={waiting.length} waiting>
          <RunRows rows={waiting} />
        </Group>
      ) : null}
      {shows("working") ? (
        <Group title={t("group.working")} count={working.length}>
          <RunRows rows={working} />
        </Group>
      ) : null}
      {shows("kept") ? (
        <Group title={t("group.kept")} count={kept.length}>
          <ul className="flex flex-col gap-2">
            {kept.map((entry) => (
              <KeptLoopRow
                key={entry.name}
                entry={entry}
                runs={runs.filter((run) => run.subject.name === entry.name).length}
              />
            ))}
          </ul>
        </Group>
      ) : null}
      {shows("finished") ? (
        <Group title={t("group.finished")} count={finished.length}>
          <RunRows rows={finished.slice(0, finishedShown)} />
          {left <= 0 ? null : (
            <span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFinishedShown(finishedShown + FINISHED_PAGE)}
              >
                {t("page.more", { n: Math.min(left, FINISHED_PAGE) })}
              </Button>
            </span>
          )}
        </Group>
      ) : null}
    </div>
  )
}

/** `/p/loops`: the loops that wait for me, those at work, those I keep, those that are over. */
export const LoopsPage = () => {
  const t = useT(LoopsMessages)
  const runsRead = useAtomValue(loopRunsAtom)
  const loopsRead = useAtomValue(loopsAtom)
  const state = loadableOf(AsyncResult.all({ runs: runsRead, loops: loopsRead }))
  const all = AsyncResult.isSuccess(runsRead) ? runsRead.value : []
  usePageContext({
    owner: "loops",
    kind: "page",
    fields: {
      page: pageField.technical("loops"),
      waiting: pageField.technical(all.filter((run) => groupOf(run) === "waiting").length),
      working: pageField.technical(all.filter((run) => groupOf(run) === "working").length),
      kept: pageField.technical(AsyncResult.isSuccess(loopsRead) ? loopsRead.value.length : 0),
    },
  })
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={<NewLoop />}
        />
      }
    >
      <AsyncContent
        state={state}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("page.error")}
        isEmpty={({ runs, loops }) => runs.length === 0 && loops.length === 0}
        empty={
          <EmptyState
            icon={Repeat}
            title={t("page.empty")}
            description={t("page.emptyHelp")}
            primary={<NewLoop />}
          />
        }
      >
        {({ runs, loops }) => <LoopList runs={runs} loops={loops} />}
      </AsyncContent>
    </Page>
  )
}
