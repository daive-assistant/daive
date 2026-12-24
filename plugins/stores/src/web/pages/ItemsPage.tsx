import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  EmptyState,
  ErrorState,
  KindIcon,
  ListSkeleton,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  LaunchOnSelected,
  type PageProps,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ChevronLeft, ChevronRight, Plus, SearchX, SlidersHorizontal, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { itemTitle } from "../../shared/items.ts"
import { listOf } from "../../shared/layout.ts"
import { widened } from "../../shared/paths.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { type ItemsPage as Found, PAGE_SIZE } from "../../shared/query.ts"
import {
  filterShapeOf,
  SORT_CHANGED,
  type Sort,
  singularOf,
  titleFieldOf,
} from "../../shared/store.ts"
import { DeleteItems, type Doomed } from "../components/DeleteDialogs.tsx"
import { Filters } from "../components/Filters.tsx"
import { ItemsCards, ItemsTable } from "../components/ItemsList.tsx"
import { WithRelated } from "../components/related.tsx"
import { type OpenStore, WithStore } from "../components/states.tsx"
import { itemsAtom, itemsKey } from "../data/atoms.ts"
import { isNarrowed, listCodec, NOTHING_ASKED, nextSort, queryOf } from "../model/listState.ts"
import { lookOf } from "../model/look.ts"
import { addRoute, listRoute, settingsRoute } from "../routes.ts"

const NO_PATH: ReadonlyArray<string> = []
const LAST_CHANGED: Sort = { field: SORT_CHANGED, descending: true }

/** Where I am in a list longer than a page. */
const Pager = ({
  page,
  total,
  onPage,
}: {
  readonly page: number
  readonly total: number
  readonly onPage: (page: number) => void
}) => {
  const t = useT(StoresMessages)
  const from = (page - 1) * PAGE_SIZE + 1
  const to = Math.min(total, page * PAGE_SIZE)
  return (
    <nav aria-label={t("list.pages")} className="flex items-center justify-between gap-3">
      <p className="text-small text-secondary tabular-nums">
        {t("list.range", { from, to, total })}
      </p>
      <span className="flex gap-2">
        <Button size="sm" icon={ChevronLeft} disabled={page === 1} onClick={() => onPage(page - 1)}>
          {t("list.previous")}
        </Button>
        <Button
          size="sm"
          iconEnd={ChevronRight}
          disabled={to >= total}
          onClick={() => onPage(page + 1)}
        >
          {t("list.next")}
        </Button>
      </span>
    </nav>
  )
}

const Items = ({ store }: { readonly store: OpenStore }) => {
  const t = useT(StoresMessages)
  const { name, title, document, type, shapes } = store
  const [state, update] = useRouteQuery(listCodec)
  const paths = document.list?.columns ?? NO_PATH
  const layout = listOf(type, document, widened(type, paths, shapes))
  const titleField = titleFieldOf(type, document)
  const singular = singularOf(name, document)
  const indexes = document.indexes.filter((field) => {
    const held = type.record[field]
    return held !== undefined && filterShapeOf(held) !== null
  })
  const result = useAtomValue(itemsAtom(itemsKey(name, queryOf(state, indexes))))
  // What was last read stays while another query is: the list does not blink at each key.
  const last = useRef<Found | null>(null)
  if (AsyncResult.isSuccess(result)) last.current = result.value
  const page = last.current
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [doomed, setDoomed] = useState<Doomed | null>(null)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("store"), store: pageField.reference(name) },
  })
  const pages = page === null ? 1 : Math.max(1, Math.ceil(page.total / PAGE_SIZE))
  useEffect(() => {
    if (page !== null && state.page > pages) update((now) => ({ ...now, page: pages }))
  }, [page, pages, state.page, update])

  const shown = page?.items ?? []
  const chosen = shown.filter((one) => selected.has(one.id))
  const look = lookOf(document)
  const add = (
    <Button variant="primary" icon={Plus} href={hrefOf(addRoute(name))}>
      {t("item.new", { name: singular })}
    </Button>
  )
  const View = layout.layout === "cards" ? ItemsCards : ItemsTable
  const order = state.sort ?? document.list?.sort ?? LAST_CHANGED
  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          leading={<KindIcon icon={look.icon} tint={look.tint} size={36} label={t("store.kind")} />}
          description={document.description || undefined}
          breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
          actions={
            <>
              <Button icon={SlidersHorizontal} href={hrefOf(settingsRoute(name))}>
                {t("store.customize")}
              </Button>
              {add}
            </>
          }
        />
      }
    >
      {page !== null && page.all === 0 ? (
        <EmptyState
          size="hero"
          icon={look.icon}
          title={t("store.empty")}
          description={t("store.emptyHelp")}
          primary={add}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          <Filters
            type={type}
            indexes={indexes}
            page={page}
            state={state}
            order={order}
            onChange={update}
          />
          {chosen.length === 0 ? null : (
            <div
              role="toolbar"
              aria-label={t("list.selected", { n: chosen.length })}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-working-line bg-working-soft px-3 py-2"
            >
              <span className="mr-auto text-small font-medium text-primary">
                {t("list.selected", { n: chosen.length })}
              </span>
              <LaunchOnSelected
                targets={chosen.map(({ id }) => ({ kind: `${StoresPlugin.id}.${name}`, id }))}
              />
              <Button
                size="sm"
                variant="danger"
                icon={Trash2}
                onClick={() =>
                  setDoomed({
                    ids: chosen.map((one) => one.id),
                    title: chosen[0] === undefined ? "" : itemTitle(chosen[0], type, titleField),
                  })
                }
              >
                {t("delete.confirm")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                {t("list.unselect")}
              </Button>
            </div>
          )}
          {AsyncResult.isFailure(result) ? (
            <ErrorState
              size="section"
              title={t("store.error")}
              message={<TextView text={causeTextOf(result.cause)} />}
            />
          ) : page === null ? (
            <ListSkeleton rows={6} />
          ) : page.total === 0 ? (
            <EmptyState
              size="section"
              framed
              icon={SearchX}
              title={t("list.nothing")}
              primary={
                isNarrowed(state) ? (
                  <Button onClick={() => update((now) => ({ ...NOTHING_ASKED, sort: now.sort }))}>
                    {t("filter.clear")}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <WithRelated type={type} shapes={shapes} paths={layout.columns} items={shown}>
                {(wide, items) => (
                  <View
                    store={name}
                    type={wide}
                    titleField={titleField}
                    columns={layout.columns}
                    items={items}
                    label={title}
                    sort={order}
                    // The server sorts by the fields of an item, not by those of what it points to.
                    sortable={(field) => Object.hasOwn(type.record, field)}
                    onSort={(field) =>
                      update((now) => ({ ...now, page: 1, sort: nextSort(now.sort, field) }))
                    }
                    selection={{ selected, onChange: setSelected }}
                    onDelete={(item, called) => setDoomed({ ids: [item.id], title: called })}
                  />
                )}
              </WithRelated>
              {page.total > PAGE_SIZE ? (
                <Pager
                  page={state.page}
                  total={page.total}
                  onPage={(next) => update((now) => ({ ...now, page: next }), { replace: false })}
                />
              ) : (
                <p className="text-small text-tertiary tabular-nums">
                  {t("list.total", { n: page.total, all: page.all })}
                </p>
              )}
            </>
          )}
        </div>
      )}
      <DeleteItems
        store={name}
        doomed={doomed}
        onClose={() => setDoomed(null)}
        onDeleted={() => setSelected(new Set())}
      />
    </Page>
  )
}

/** `/p/stores/s/:store`: the items of a store, searched, filtered and sorted. */
export const ItemsPage = ({ params }: PageProps) => {
  const { store: name = "" } = params
  return <WithStore name={name}>{(store) => <Items key={name} store={store} />}</WithStore>
}
