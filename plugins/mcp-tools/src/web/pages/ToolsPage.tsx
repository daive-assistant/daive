import type { MyScript } from "@daive/plugin-scripts/shared"
import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  GroupLabel,
  IconButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  loadableOf,
  navigate,
  oneOfParam,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import {
  ArrowUpFromLine,
  BookOpen,
  Globe,
  Hand,
  ListFilter,
  PenLine,
  Phone,
  Sparkles,
  TriangleAlert,
  Wrench,
} from "lucide-react"
import { useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import { parametersOf } from "../../shared/modelView.ts"
import type { ToolEntry, ToolsState } from "../../shared/rpcs.ts"
import { ExamplesDialog } from "../components/ExamplesDialog.tsx"
import { PromoteDialog } from "../components/PromoteDialog.tsx"
import { ScriptTile } from "../components/ScriptTile.tsx"
import { ToolRow } from "../components/ToolRow.tsx"
import { callsAtom, toolsAtom, usersAtom } from "../data/atoms.ts"
import {
  filterTools,
  groupOf,
  inGroups,
  promotable,
  TOOL_FILTERS,
  type ToolCall,
  type ToolFilter,
  toLookAt,
} from "../model/tools.ts"
import { PLUGIN_ID, toolRoute, writeScriptHref } from "../routes.ts"

interface Query {
  readonly query: string
  readonly filter: ToolFilter
  /** The script `Promote a script` is opened on; `""`: none chosen; `null`: closed. */
  readonly promote: string | null
}

const CODEC: QueryCodec<Query> = {
  decode: (params) => ({
    query: params.get("q") ?? "",
    filter: oneOfParam(params, "filter", TOOL_FILTERS) ?? "all",
    promote: params.get("promote"),
  }),
  encode: ({ query, filter, promote }) => {
    const params = paramsOf({ q: query, filter: filter === "all" ? null : filter })
    if (promote !== null) params.set("promote", promote)
    return searchOf(params)
  },
}

/** The page's numbers, in one quiet line under the header. */
const Stats = ({
  state,
  calls,
}: {
  readonly state: ToolsState
  readonly calls: ReadonlyMap<string, ReadonlyArray<ToolCall>>
}) => {
  const t = useT(ToolsMessages)
  const everywhere = state.tools.filter((one) => one.document?.everywhere === true).length
  const unavailable = state.tools.filter((one) => one.issues.length > 0).length
  const toAccept = state.tools.filter(
    (one) => one.issues.length === 0 && one.standing !== "accepted",
  ).length
  const called = state.tools.reduce((sum, one) => sum + (calls.get(one.name)?.length ?? 0), 0)
  const facts = [
    { icon: Wrench, tone: "", shown: true, text: t("stats.tools", { count: state.tools.length }) },
    {
      icon: Globe,
      tone: "",
      shown: everywhere > 0,
      text: t("stats.everywhere", { count: everywhere }),
    },
    {
      icon: Hand,
      tone: "text-waiting",
      shown: toAccept > 0,
      text: t("stats.toAccept", { count: toAccept }),
    },
    {
      icon: TriangleAlert,
      tone: "text-danger",
      shown: unavailable > 0,
      text: t("stats.unavailable", { count: unavailable }),
    },
    { icon: Phone, tone: "", shown: called > 0, text: t("stats.calls", { count: called }) },
  ]
  return (
    <p
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-secondary"
      data-testid="tools-stats"
    >
      {facts.map(({ icon: Icon, tone, shown, text }, index) =>
        shown ? (
          <span key={index} className={`inline-flex items-center gap-1.5 ${tone}`}>
            <Icon aria-hidden className="size-3.5" />
            {text}
          </span>
        ) : null,
      )}
    </p>
  )
}

/** A few of my scripts not promoted yet, one click each. */
const Suggestions = ({
  scripts,
  onPromote,
}: {
  readonly scripts: ReadonlyArray<MyScript>
  readonly onPromote: (script: string) => void
}) => {
  const t = useT(ToolsMessages)
  if (scripts.length === 0) return null
  return (
    <Card>
      <div className="flex flex-col gap-3" data-testid="tools-suggestions">
        <div className="flex items-start gap-2">
          <Sparkles aria-hidden className="mt-0.5 size-4 text-accent" />
          <div className="flex flex-col gap-0.5">
            <h2 className="text-small font-semibold text-primary">{t("suggest.title")}</h2>
            <p className="text-small text-secondary">{t("suggest.help")}</p>
          </div>
        </div>
        <ul className="grid gap-2 @xl:grid-cols-2 @4xl:grid-cols-3">
          {scripts.slice(0, 6).map((script) => (
            <li
              key={script.name}
              className="flex min-w-0 items-center gap-2.5 rounded-lg border border-subtle px-3 py-2"
            >
              <ScriptTile script={script.name} size={24} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-small font-medium text-primary">
                  <TextView text={script.label} />
                </span>
                <span className="truncate text-caption text-tertiary">
                  {t("list.parameters", { count: parametersOf(script).length })}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                icon={ArrowUpFromLine}
                aria-label={t("suggest.promoteOf", { script: script.name })}
                onClick={() => onPromote(script.name)}
              >
                {t("suggest.promote")}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

/**
 * `/p/mcp-tools`: my MCP Tools, searched, filtered and by group, each a rich row; `Promote a
 * script`, the examples, and the scripts I could promote.
 */
export const ToolsPage = () => {
  const t = useT(ToolsMessages)
  const [{ query, filter, promote }, update] = useRouteQuery(CODEC)
  const value = loadableOf(useAtomValue(toolsAtom))
  const users = useAtomValue(usersAtom)
  const calls = useAtomValue(callsAtom)
  const ready = value._tag === "Ready" ? value.value : null
  const [examples, setExamples] = useState(false)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("tools"),
      tools: pageField.technical(ready?.tools.length ?? null),
      filter: pageField.technical(filter),
      query: pageField.written(query === "" ? null : query),
    },
  })
  const openPromote = (script: string) => update((now) => ({ ...now, promote: script }))

  const promoteButton = (
    <Button variant="primary" icon={ArrowUpFromLine} onClick={() => openPromote("")}>
      {t("page.promote")}
    </Button>
  )
  const examplesButton = (
    <Button
      variant="secondary"
      icon={BookOpen}
      disabled={ready === null}
      onClick={() => setExamples(true)}
    >
      {t("page.fromExample")}
    </Button>
  )
  // Its words leave the header first when the page is narrow: its description keeps its place.
  const writeButton = (
    <>
      <span className="hidden @[1000px]:contents">
        <Button variant="ghost" icon={PenLine} href={writeScriptHref()}>
          {t("page.write")}
        </Button>
      </span>
      <span className="contents @[1000px]:hidden">
        <IconButton icon={PenLine} label={t("page.write")} href={writeScriptHref()} />
      </span>
    </>
  )
  const suggestions =
    ready === null ? null : (
      <Suggestions scripts={promotable(ready.scripts)} onPromote={openPromote} />
    )

  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              {writeButton}
              {examplesButton}
              {promoteButton}
            </>
          }
        />
      }
    >
      <AsyncContent
        state={value}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("page.error")}
        isEmpty={(all) => all.tools.length === 0}
        empty={
          <div className="flex flex-col gap-4">
            <EmptyState
              icon={Wrench}
              size="hero"
              title={t("list.empty")}
              description={t("list.emptyHelp")}
              primary={promoteButton}
              secondary={examplesButton}
            />
            {suggestions}
          </div>
        }
      >
        {(all) => {
          const shown = inGroups(filterTools(all.tools, query, filter, users))
          const attention = all.tools.filter(toLookAt).length
          const counts: Record<ToolFilter, number> = {
            all: all.tools.length,
            everywhere: all.tools.filter((one) => one.document?.everywhere === true).length,
            actions: all.tools.filter((one) => users.has(one.name)).length,
            attention,
          }
          return (
            <div className="flex flex-col gap-4">
              <Stats state={all} calls={calls} />
              <div className="flex flex-wrap items-center gap-2">
                <SearchField
                  className="min-w-56 flex-1"
                  value={query}
                  onChange={(next) => update((now) => ({ ...now, query: next }))}
                  placeholder={t("page.search")}
                  count={query === "" ? undefined : shown.length}
                />
                <SegmentedControl
                  aria-label={t("page.filter")}
                  value={filter}
                  onChange={(next) => update((now) => ({ ...now, filter: next }))}
                  options={TOOL_FILTERS.filter(
                    (one) => one !== "attention" || attention > 0 || filter === one,
                  ).map((one) => ({
                    value: one,
                    label: t(`filter.${one}`),
                    count: counts[one],
                  }))}
                />
              </div>
              {shown.length === 0 ? (
                <EmptyState
                  icon={ListFilter}
                  title={t("page.noMatch")}
                  primary={
                    <Button
                      variant="secondary"
                      onClick={() => update((now) => ({ ...now, query: "", filter: "all" }))}
                    >
                      {t("page.clearFilters")}
                    </Button>
                  }
                />
              ) : (
                <List<ToolEntry>
                  aria-label={t("page.title")}
                  variant="card"
                  items={shown}
                  getKey={(tool) => tool.name}
                  onOpen={(tool) => navigate(toolRoute(tool.name))}
                  {...(shown.some((tool) => groupOf(tool) !== "")
                    ? {
                        grouped: groupOf,
                        groupLabel: (group: string, count: number, id: string) => (
                          <GroupLabel id={id} count={count}>
                            {group === "" ? t("page.ungrouped") : group}
                          </GroupLabel>
                        ),
                      }
                    : {})}
                  renderRow={(tool) => (
                    <ToolRow
                      tool={tool}
                      users={users.get(tool.name) ?? []}
                      calls={calls.get(tool.name) ?? []}
                    />
                  )}
                />
              )}
              {suggestions}
              <p className="text-caption break-all text-tertiary">
                {t("page.folder", { path: all.folder })}
              </p>
            </div>
          )
        }}
      </AsyncContent>
      {examples && ready !== null ? (
        <ExamplesDialog state={ready} onClose={() => setExamples(false)} />
      ) : null}
      {promote === null ? null : (
        <PromoteDialog
          key={promote}
          script={promote === "" ? null : promote}
          onClose={() => {
            update((now) => ({ ...now, promote: null }))
          }}
        />
      )}
    </Page>
  )
}
