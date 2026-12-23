import { pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  EmptyState,
  FilterButton,
  GroupLabel,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
  toast,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  eventGroupsOf,
  eventKindsAtom,
  heldSessionsAtom,
  hrefOf,
  loadableOf,
  navigate,
  paramsOf,
  type QueryCodec,
  searchOf,
  useEventSourceLabel,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ListFilter, Plus, Radio, Sparkles, TriangleAlert } from "lucide-react"
import { EventRowView, rowRoute, useRowLabel } from "../components/EventRowView.tsx"
import {
  discardEventDraftAtom,
  eventDraftsAtom,
  eventNamesAtom,
  myEventsAtom,
} from "../data/events.ts"
import { EventsWebMessages } from "../messages.ts"
import { draftRoute, newRoute } from "../model/addresses.ts"
import {
  ALL,
  countsOf,
  draftsBeingWritten,
  type EventRow,
  filterRows,
  MINE,
  rowsOf,
  seenOf,
} from "../model/list.ts"

interface Query {
  readonly query: string
  readonly group: string
}

const CODEC: QueryCodec<Query> = {
  decode: (params) => ({ query: params.get("q") ?? "", group: params.get("from") ?? ALL }),
  encode: ({ query, group }) =>
    searchOf(paramsOf({ q: query, from: group === ALL ? null : group })),
}

/** What I started and did not save, with those Claude writes in now. */
const Drafts = () => {
  const t = useT(EventsWebMessages)
  const text = useText()
  const drafts = useAtomValue(eventDraftsAtom)
  const sessions = useAtomValue(heldSessionsAtom)
  const discard = useAtomSet(discardEventDraftAtom, { mode: "promiseExit" })
  const writing = draftsBeingWritten(AsyncResult.isSuccess(sessions) ? sessions.value : [])
  return (
    <DraftsSection
      drafts={AsyncResult.isSuccess(drafts) ? drafts.value : []}
      failure={
        AsyncResult.isFailure(drafts) ? <TextView text={causeTextOf(drafts.cause)} /> : undefined
      }
      routeOf={(id) => draftRoute(id)}
      icon={Radio}
      originOf={(origin) =>
        origin.startsWith("copy:") ? t("list.copyOf", { name: origin.slice("copy:".length) }) : null
      }
      writing={(id) => writing.has(id)}
      onDiscard={async (id) => {
        const exit = await discard({ payload: { id } })
        if (Exit.isFailure(exit)) {
          toast({
            tone: "danger",
            title: t("list.discardFailed", { reason: text(causeTextOf(exit.cause)) }),
          })
        }
      }}
    />
  )
}

/** `/events`: my events, then those Daive and its plugins record, searched and kept to a group. */
const EventsPage = () => {
  const t = useT(EventsWebMessages)
  const sourceLabel = useEventSourceLabel()
  const labelOf = useRowLabel()
  const [{ query, group }, update] = useRouteQuery(CODEC)
  const mine = loadableOf(useAtomValue(myEventsAtom))
  const known = useAtomValue(eventKindsAtom)
  const names = useAtomValue(eventNamesAtom)
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("events"),
      from: pageField.technical(group),
      query: pageField.written(query === "" ? null : query),
    },
  })
  const groups = eventGroupsOf(AsyncResult.isSuccess(known) ? known.value : [])
  const nameOf = (id: string) => {
    const found = groups.find((one) => one.id === id)
    return id === MINE || found === undefined ? t("list.mine") : sourceLabel(found.source)
  }
  const create = (
    <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
      {t("list.new")}
    </Button>
  )
  const withClaude = (
    <Button variant="secondary" icon={Sparkles} href={hrefOf(newRoute({ claude: true }))}>
      {t("list.claude")}
    </Button>
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("intro")}
          actions={
            <>
              {withClaude}
              {create}
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-6">
        <Drafts />
        <AsyncContent
          state={mine}
          skeleton={<ListSkeleton rows={5} />}
          errorTitle={t("list.error")}
        >
          {(entries) => {
            const rows = rowsOf(entries, groups)
            const counts = countsOf(rows)
            const shown = filterRows(rows, query, group, labelOf)
            const ids = [ALL, MINE, ...[...counts.keys()].filter((one) => one !== MINE)]
            return (
              <div className="flex min-w-0 flex-col gap-4">
                {entries.length === 0 && query === "" && (group === ALL || group === MINE) ? (
                  <EmptyState
                    icon={Radio}
                    size="section"
                    title={t("list.empty")}
                    description={t("list.emptyHelp")}
                    primary={create}
                    secondary={withClaude}
                  />
                ) : null}
                {AsyncResult.isFailure(known) ? (
                  <Banner tone="danger" icon={TriangleAlert}>
                    <span className="font-medium">{t("list.kindsError")}</span>
                    <span className="block break-words">
                      <TextView text={causeTextOf(known.cause)} />
                    </span>
                  </Banner>
                ) : null}
                {rows.length === 0 ? null : (
                  <div className="flex flex-col gap-3">
                    <SearchField
                      pageSearch
                      value={query}
                      onChange={(next) => update((now) => ({ ...now, query: next }))}
                      placeholder={t("list.search")}
                      count={query === "" ? undefined : shown.length}
                    />
                    {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above */}
                    <div
                      role="group"
                      aria-label={t("list.filter")}
                      className="flex flex-wrap gap-1.5"
                    >
                      {ids.map((one) => (
                        <FilterButton
                          key={one}
                          label={one === ALL ? t("list.all") : nameOf(one)}
                          count={one === ALL ? rows.length : (counts.get(one) ?? 0)}
                          active={group === one}
                          onClick={() => update((now) => ({ ...now, group: one }))}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {shown.length > 0 ? (
                  <List<EventRow>
                    aria-label={t("title")}
                    variant="card"
                    items={shown}
                    getKey={(row) => row.key}
                    onOpen={(row) => navigate(rowRoute(row))}
                    grouped={(row) => row.group}
                    groupLabel={(id, count, labelId) => (
                      <GroupLabel id={labelId} count={count}>
                        {id === MINE ? t("list.mineGroup") : nameOf(id)}
                      </GroupLabel>
                    )}
                    renderRow={(row) => <EventRowView row={row} seen={seenOf(names, row.key)} />}
                  />
                ) : query !== "" || (group !== ALL && group !== MINE) ? (
                  <EmptyState
                    icon={ListFilter}
                    title={t("list.noMatch")}
                    primary={
                      <Button
                        variant="secondary"
                        onClick={() => update(() => ({ query: "", group: ALL }))}
                      >
                        {t("list.clear")}
                      </Button>
                    }
                  />
                ) : null}
              </div>
            )
          }}
        </AsyncContent>
      </div>
    </Page>
  )
}

export default EventsPage
