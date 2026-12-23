import { literal, pageField, type RunSummary } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Chip,
  EmptyState,
  FilterButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  hrefOf,
  loadableOf,
  navigate,
  useKindLook,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Play } from "lucide-react"
import { kindLabelOf } from "../../catalog/index.ts"
import { QueueBlock, QueueControls } from "../components/QueueBlock.tsx"
import { RunRow } from "../components/RunRow.tsx"
import { useNow } from "../components/useNow.ts"
import { runsAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  actionLabelOf,
  filterOf,
  isPlainSession,
  kindCounts,
  queryOf,
  RUN_TABS,
  type RunsFilter,
  runRoute,
  runsShown,
  SESSION_KIND,
  tabCounts,
} from "../model/runsModel.ts"

/** What the queue's block shows, and the list then leaves out. */
const IN_QUEUE_BLOCK: ReadonlySet<RunSummary["status"]> = new Set([
  "queued",
  "preparing",
  "running",
])

/**
 * `/runs`: the queue's block on top when no filter is on (what works, what waits for my go-ahead,
 * what is up next), then a search, the statuses as filter buttons with their counts (a status without runs
 * hides unless it is on), then the kinds of action; the top runs, what waits for me first. Plain
 * sessions hide unless their kind is picked. Everything is in the URL
 * (`?status=&kind=&action=&q=`).
 */
const RunsPage = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("runs") } })
  const t = useT(RunsWebMessages)
  const show = useText()
  const query = useQuery()
  const filter = filterOf(query)
  const catalog = useAtomValue(catalogValueAtom)
  const lookOf = useKindLook()
  const state = loadableOf(useAtomValue(runsAtom))
  const live =
    state._tag === "Ready" &&
    state.value.some((run) => run.status === "running" || run.status === "preparing")
  const now = useNow(live)
  const go = (next: RunsFilter) => navigate(`/runs${queryOf(next)}`, { replace: true })
  const labelOf = (run: RunSummary) => show(run.label)
  const kinds = catalog?.actionKinds ?? []
  const kindLabel = (kind: string) => {
    const info = kinds.find((one) => one.kind === kind)
    return show(info?.plural ?? kindLabelOf(catalog, { kind, name: "" }))
  }

  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("description")}
          actions={<QueueControls />}
        />
      }
    >
      <AsyncContent
        state={state}
        skeleton={<ListSkeleton rows={5} />}
        errorTitle={t("loadFailed")}
        isEmpty={(runs) => runs.length === 0}
        empty={
          <EmptyState
            icon={Play}
            size="hero"
            title={t("emptyTitle")}
            description={t("emptyDescription")}
            primary={
              <Button variant="primary" href={hrefOf("/workspaces")}>
                {t("seeWorkspaces")}
              </Button>
            }
          />
        }
      >
        {(runs) => {
          const action = filter.action ?? null
          const counts = tabCounts(runs, filter, labelOf)
          // Without a filter, the queue's block says what waits and works: the list, the rest.
          const plain =
            filter.tab === "all" &&
            filter.kind === null &&
            action === null &&
            (filter.q ?? "") === ""
          const shown = runsShown(runs, filter, labelOf).filter(
            (run) => !plain || !IN_QUEUE_BLOCK.has(run.status),
          )
          const total = tabCounts(runs, { kind: filter.kind, action }).all
          const presentKinds = kindCounts(
            runs,
            kinds.map((one) => one.kind),
          )
          const hidden =
            filter.kind === null && action === null
              ? runs.filter((run) => run.parent === null && isPlainSession(run)).length
              : 0
          const filtered = filter.tab !== "all" || filter.kind !== null || (filter.q ?? "") !== ""
          return (
            <div className="flex flex-col gap-4">
              {plain ? <QueueBlock /> : null}
              <div className="flex flex-wrap items-center gap-2">
                <SearchField
                  value={filter.q ?? ""}
                  onChange={(q) => go({ ...filter, q })}
                  placeholder={t("searchRuns")}
                  aria-label={t("searchRuns")}
                  className="min-w-48 sm:max-w-72"
                />
                <fieldset aria-label={t("statusLabel")} className="flex flex-wrap gap-2">
                  {RUN_TABS.filter(
                    (tab) => tab === "all" || counts[tab] > 0 || filter.tab === tab,
                  ).map((tab) => (
                    <FilterButton
                      key={tab}
                      label={t(`tab.${tab}`)}
                      count={counts[tab]}
                      active={filter.tab === tab}
                      danger={tab === "failed" && filter.tab !== tab}
                      onClick={() => go({ ...filter, tab: filter.tab === tab ? "all" : tab })}
                    />
                  ))}
                </fieldset>
                {presentKinds.length < 2 && filter.kind === null ? null : (
                  <>
                    <span aria-hidden className="mx-1 h-5 w-px bg-default" />
                    <fieldset aria-label={t("kindsLabel")} className="flex flex-wrap gap-2">
                      {presentKinds.map(({ kind, count }) => (
                        <FilterButton
                          key={kind}
                          icon={lookOf(kind).icon}
                          label={kindLabel(kind)}
                          count={count}
                          active={filter.kind === kind}
                          onClick={() =>
                            go({ ...filter, kind: filter.kind === kind ? null : kind })
                          }
                        />
                      ))}
                    </fieldset>
                  </>
                )}
                {action === null ? null : (
                  <span className="flex min-w-0 items-center gap-2 text-small text-secondary">
                    {t("onlyAction")}
                    <Chip
                      onRemove={() => go({ ...filter, action: null })}
                      removeLabel={t("everyRun")}
                    >
                      <TextView text={actionLabelOf(runs, action) ?? literal(action.name)} />
                    </Chip>
                  </span>
                )}
                <span className="ml-auto text-small text-secondary tabular-nums">
                  {t("shownOf", { shown: shown.length, total })}
                </span>
              </div>
              {shown.length === 0 ? (
                <EmptyState
                  icon={Play}
                  title={filtered ? t("emptyFilter") : t("emptyTab")}
                  primary={
                    filtered ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => go({ tab: "all", kind: null, action })}
                      >
                        {t("showAll")}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <List
                  aria-label={t("title")}
                  items={shown}
                  getKey={(run) => run.id}
                  onOpen={(run) => navigate(runRoute(run.id))}
                  renderRow={(run) => <RunRow run={run} now={now} />}
                />
              )}
              {hidden === 0 ? null : (
                <p className="flex flex-wrap items-center gap-2 text-small text-secondary">
                  {t("sessionsHidden", { n: hidden })}
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => go({ ...filter, kind: SESSION_KIND })}
                  >
                    {t("showSessions")}
                  </Button>
                </p>
              )}
            </div>
          )
        }}
      </AsyncContent>
    </Page>
  )
}

export default RunsPage
