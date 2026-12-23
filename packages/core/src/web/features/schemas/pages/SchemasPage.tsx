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
  catalogAtom,
  causeTextOf,
  DraftsSection,
  heldSessionsAtom,
  hrefOf,
  loadableOf,
  namedSchemasAtom,
  navigate,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  usePluginName,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ListFilter, Plus, Shapes, Sparkles, TriangleAlert } from "lucide-react"
import { NoLongerFits } from "../components/SchemaBits.tsx"
import { rowRoute, SchemaRowView, useRowLabel } from "../components/SchemaRowView.tsx"
import { discardSchemaDraftAtom, mySchemasAtom, schemaDraftsAtom } from "../data/schemas.ts"
import { SchemasWebMessages } from "../messages.ts"
import { draftRoute, newRoute } from "../model/addresses.ts"
import {
  ALL,
  countsOf,
  draftsBeingWritten,
  filterRows,
  MINE,
  originOf,
  rowsOf,
  type SchemaRow,
} from "../model/list.ts"

interface Query {
  readonly query: string
  readonly origin: string
}

const CODEC: QueryCodec<Query> = {
  decode: (params) => ({ query: params.get("q") ?? "", origin: params.get("from") ?? ALL }),
  encode: ({ query, origin }) =>
    searchOf(paramsOf({ q: query, from: origin === ALL ? null : origin })),
}

/** What I started and did not save, with those Claude writes in now. */
const Drafts = () => {
  const t = useT(SchemasWebMessages)
  const text = useText()
  const drafts = useAtomValue(schemaDraftsAtom)
  const sessions = useAtomValue(heldSessionsAtom)
  const discard = useAtomSet(discardSchemaDraftAtom, { mode: "promiseExit" })
  const writing = draftsBeingWritten(AsyncResult.isSuccess(sessions) ? sessions.value : [])
  return (
    <DraftsSection
      drafts={AsyncResult.isSuccess(drafts) ? drafts.value : []}
      failure={
        AsyncResult.isFailure(drafts) ? <TextView text={causeTextOf(drafts.cause)} /> : undefined
      }
      routeOf={(id) => draftRoute(id)}
      icon={Shapes}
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

/** `/schemas`: my schemas, then those given, searched, and kept to where they come from. */
const SchemasPage = () => {
  const t = useT(SchemasWebMessages)
  const pluginName = usePluginName()
  const labelOf = useRowLabel()
  const [{ query, origin }, update] = useRouteQuery(CODEC)
  const mine = loadableOf(useAtomValue(mySchemasAtom))
  const catalog = useAtomValue(catalogAtom)
  const schemas = useAtomValue(namedSchemasAtom)
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("schemas"),
      from: pageField.technical(origin),
      query: pageField.written(query === "" ? null : query),
    },
  })
  const nameOf = (one: string) => (one === MINE ? t("list.mine") : pluginName(one))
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
        <NoLongerFits />
        <AsyncContent
          state={mine}
          skeleton={<ListSkeleton rows={5} />}
          errorTitle={t("list.error")}
        >
          {(entries) => {
            const rows = rowsOf(entries, schemas, pluginName)
            const counts = countsOf(rows)
            const shown = filterRows(rows, query, origin, labelOf)
            const origins = [ALL, MINE, ...[...counts.keys()].filter((one) => one !== MINE)]
            return (
              <div className="flex min-w-0 flex-col gap-4">
                {entries.length === 0 && query === "" && (origin === ALL || origin === MINE) ? (
                  <EmptyState
                    icon={Shapes}
                    size="section"
                    title={t("list.empty")}
                    description={t("list.emptyHelp")}
                    primary={create}
                    secondary={withClaude}
                  />
                ) : null}
                {AsyncResult.isFailure(catalog) ? (
                  <Banner tone="danger" icon={TriangleAlert}>
                    <span className="font-medium">{t("list.catalogError")}</span>
                    <span className="block break-words">
                      <TextView text={causeTextOf(catalog.cause)} />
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
                      {origins.map((one) => (
                        <FilterButton
                          key={one}
                          label={one === ALL ? t("list.all") : nameOf(one)}
                          count={one === ALL ? rows.length : (counts.get(one) ?? 0)}
                          active={origin === one}
                          onClick={() => update((now) => ({ ...now, origin: one }))}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {shown.length > 0 ? (
                  <List<SchemaRow>
                    aria-label={t("title")}
                    variant="card"
                    items={shown}
                    getKey={(row) => row.key}
                    onOpen={(row) => navigate(rowRoute(row))}
                    grouped={originOf}
                    groupLabel={(group, count, id) => (
                      <GroupLabel id={id} count={count}>
                        {group === MINE
                          ? t("list.mineGroup")
                          : t("list.from", { plugin: nameOf(group) })}
                      </GroupLabel>
                    )}
                    renderRow={(row) => <SchemaRowView row={row} />}
                  />
                ) : query !== "" || (origin !== ALL && origin !== MINE) ? (
                  <EmptyState
                    icon={ListFilter}
                    title={t("list.noMatch")}
                    primary={
                      <Button
                        variant="secondary"
                        onClick={() => update(() => ({ query: "", origin: ALL }))}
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

export default SchemasPage
