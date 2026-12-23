import { pageField, type VariableEntry, variableRoute } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Banner,
  Button,
  EmptyState,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
} from "@daive/sdk/ui"
import {
  hrefOf,
  loadableOf,
  navigate,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  useRouteQuery,
  useTypeWords,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Link2, ListFilter, Plus, ShieldAlert, TriangleAlert, Variable } from "lucide-react"
import { useUsers, ValueGlance, VariableIcon } from "../components/VariableBits.tsx"
import { variablesAtom } from "../data/variables.ts"
import { VariablesWebMessages } from "../messages.ts"
import { filterEntries, NEW, toApprove } from "../model/list.ts"

const CODEC: QueryCodec<{ readonly query: string }> = {
  decode: (params) => ({ query: params.get("q") ?? "" }),
  encode: ({ query }) => searchOf(paramsOf({ q: query })),
}

/** One variable of the list: its name, its value at a glance, and what is wrong or waits for me. */
const VariableRow = ({ entry }: { readonly entry: VariableEntry }) => {
  const t = useT(VariablesWebMessages)
  const words = useTypeWords()
  const users = useUsers(entry.name)
  const { document, issues } = entry
  return (
    <div className="relative flex min-w-0 items-start gap-3 px-4 py-3.5">
      <VariableIcon document={document} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <a
            href={hrefOf(variableRoute(entry.name))}
            data-row-link=""
            tabIndex={-1}
            className="min-w-0 truncate font-mono text-mono font-medium text-primary outline-hidden after:absolute after:inset-0 after:content-['']"
          >
            {entry.name}
          </a>
          {document === null ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.unreadable")}
            </Badge>
          ) : (
            <span className="text-small text-tertiary">{words(document.type)}</span>
          )}
          {document !== null && issues.length > 0 ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.issues", { count: issues.length })}
            </Badge>
          ) : null}
          {toApprove(entry) ? (
            <Badge tone="waiting" icon={ShieldAlert}>
              {t("list.toApprove")}
            </Badge>
          ) : null}
        </div>
        {document === null || document.description.trim() === "" ? null : (
          <p className="line-clamp-2 text-small text-secondary">{document.description}</p>
        )}
        {document === null ? null : <ValueGlance value={document.value} />}
        {users === null ? null : (
          <span className="inline-flex items-center gap-1 text-caption text-tertiary">
            <Link2 aria-hidden className="size-3" />
            {users.length === 0 ? t("list.unused") : t("list.uses", { count: users.length })}
          </span>
        )}
      </div>
    </div>
  )
}

/** `/variables`: the variables of the project, searched, those to approve told first. */
const VariablesPage = () => {
  const t = useT(VariablesWebMessages)
  const [{ query }, update] = useRouteQuery(CODEC)
  const variables = loadableOf(useAtomValue(variablesAtom))
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("variables"),
      query: pageField.written(query === "" ? null : query),
    },
  })
  const create = (
    <Button variant="primary" icon={Plus} href={hrefOf(NEW)}>
      {t("list.new")}
    </Button>
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("intro")}
          actions={create}
        />
      }
    >
      <AsyncContent
        state={variables}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("list.error")}
      >
        {(entries) => {
          if (entries.length === 0) {
            return (
              <EmptyState
                icon={Variable}
                size="section"
                title={t("list.empty")}
                description={t("list.emptyHelp")}
                primary={create}
              />
            )
          }
          const waiting = entries.filter(toApprove).length
          const shown = filterEntries(entries, query)
          return (
            <div className="flex min-w-0 flex-col gap-4">
              {waiting === 0 ? null : (
                <Banner tone="waiting" icon={ShieldAlert}>
                  {t("list.waiting", { count: waiting })}
                </Banner>
              )}
              <SearchField
                pageSearch
                value={query}
                onChange={(next) => update(() => ({ query: next }))}
                placeholder={t("list.search")}
                count={query === "" ? undefined : shown.length}
              />
              {shown.length > 0 ? (
                <List<VariableEntry>
                  aria-label={t("title")}
                  variant="card"
                  items={shown}
                  getKey={(entry) => entry.name}
                  onOpen={(entry) => navigate(variableRoute(entry.name))}
                  renderRow={(entry) => <VariableRow entry={entry} />}
                />
              ) : (
                <EmptyState
                  icon={ListFilter}
                  title={t("list.noMatch")}
                  primary={
                    <Button variant="secondary" onClick={() => update(() => ({ query: "" }))}>
                      {t("list.clear")}
                    </Button>
                  }
                />
              )}
            </div>
          )
        }}
      </AsyncContent>
    </Page>
  )
}

export default VariablesPage
