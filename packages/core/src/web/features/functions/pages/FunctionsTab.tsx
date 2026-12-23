import { pageField } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  FilterButton,
  GroupLabel,
  ListSkeleton,
  SearchField,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  loadableOf,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  usePluginName,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ListFilter, SquareFunction } from "lucide-react"
import { SettingsFrame } from "../../settings/index.ts"
import { FunctionRow } from "../components/FunctionRow.tsx"
import { FunctionsWebMessages } from "../messages.ts"
import { ALL, byPlugin, countsOf, type FunctionsFilter, filterFunctions } from "../model/list.ts"

interface Query extends FunctionsFilter {
  /** The function unfolded, by its whole name. */
  readonly open: string | null
}

const NO_FILTER: FunctionsFilter = { query: "", from: ALL, does: ALL }

const CODEC: QueryCodec<Query> = {
  decode: (params) => {
    const does = params.get("does")
    return {
      query: params.get("q") ?? "",
      from: params.get("from") ?? ALL,
      does: does === "read" || does === "write" ? does : ALL,
      open: params.get("open"),
    }
  },
  encode: ({ query, from, does, open }) =>
    searchOf(
      paramsOf({
        q: query,
        from: from === ALL ? null : from,
        does: does === ALL ? null : does,
        open,
      }),
    ),
}

/** `/settings/functions`: every function the plugins give, searched, and unfolded in place. */
const FunctionsTab = () => {
  const t = useT(FunctionsWebMessages)
  const show = useText()
  const pluginName = usePluginName()
  const [{ open, ...filter }, update] = useRouteQuery(CODEC)
  const catalog = loadableOf(useAtomValue(catalogAtom))
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("settings.functions"),
      from: pageField.technical(filter.from),
      query: pageField.written(filter.query === "" ? null : filter.query),
      function: open === null ? pageField.technical(null) : pageField.reference(open),
    },
  })
  return (
    <SettingsFrame title={t("title")} description={t("intro")} current="/settings/functions">
      <AsyncContent state={catalog} skeleton={<ListSkeleton rows={8} />} errorTitle={t("error")}>
        {({ functions }) => {
          const all = byPlugin(functions, pluginName)
          if (all.length === 0) {
            return (
              <EmptyState
                icon={SquareFunction}
                size="section"
                title={t("empty")}
                description={t("emptyHelp")}
              />
            )
          }
          const counts = countsOf(all)
          const shown = filterFunctions(all, filter, (one) => show(one.label))
          return (
            <div className="@container/functions flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-3">
                <SearchField
                  pageSearch
                  value={filter.query}
                  onChange={(query) => update((now) => ({ ...now, query }))}
                  placeholder={t("search")}
                  count={filter.query === "" ? undefined : shown.length}
                />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above */}
                  <div role="group" aria-label={t("from")} className="flex flex-wrap gap-1.5">
                    {[ALL, ...counts.keys()].map((one) => (
                      <FilterButton
                        key={one}
                        label={one === ALL ? t("all") : pluginName(one)}
                        count={one === ALL ? all.length : (counts.get(one) ?? 0)}
                        active={filter.from === one}
                        onClick={() => update((now) => ({ ...now, from: one }))}
                      />
                    ))}
                  </div>
                  <SegmentedControl
                    aria-label={t("does")}
                    value={filter.does}
                    onChange={(does) => update((now) => ({ ...now, does }))}
                    options={[
                      { value: ALL, label: t("all") },
                      { value: "read", label: t("reads") },
                      { value: "write", label: t("writes") },
                    ]}
                  />
                </div>
              </div>
              {shown.length === 0 ? (
                <EmptyState
                  icon={ListFilter}
                  title={t("noMatch")}
                  primary={
                    <Button
                      variant="secondary"
                      onClick={() => update((now) => ({ ...now, ...NO_FILTER }))}
                    >
                      {t("clear")}
                    </Button>
                  }
                />
              ) : (
                [...countsOf(shown)].map(([plugin, count]) => (
                  <section key={plugin} className="flex min-w-0 flex-col gap-2">
                    <GroupLabel count={count}>{pluginName(plugin)}</GroupLabel>
                    <Card padding="none">
                      <ul className="flex min-w-0 flex-col divide-y divide-subtle">
                        {shown
                          .filter((one) => one.plugin === plugin)
                          .map((one) => (
                            <FunctionRow
                              key={one.id}
                              fn={one}
                              open={open === one.id}
                              onToggle={() =>
                                update((now) => ({
                                  ...now,
                                  open: now.open === one.id ? null : one.id,
                                }))
                              }
                            />
                          ))}
                      </ul>
                    </Card>
                  </section>
                ))
              )}
            </div>
          )
        }}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default FunctionsTab
