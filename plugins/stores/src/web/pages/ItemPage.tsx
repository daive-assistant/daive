import { pageField } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Card,
  Chip,
  CopyButton,
  ErrorState,
  IconButton,
  KindIcon,
  Menu,
  Page,
  PageHeader,
  RelativeTime,
} from "@daive/sdk/ui"
import {
  ActionsMenu,
  ActivityBadge,
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  TargetLinks,
  usePageContext,
  WhatRanHere,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { EllipsisVertical, Pencil, Quote, Trash2 } from "lucide-react"
import { type ReactNode, useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { type Item, itemIssues, itemTitle } from "../../shared/items.ts"
import { pageOf, shownPaths } from "../../shared/layout.ts"
import { widened } from "../../shared/paths.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { singularOf, titleFieldOf } from "../../shared/store.ts"
import { DeleteItems, type Doomed } from "../components/DeleteDialogs.tsx"
import { ItemSection } from "../components/ItemView.tsx"
import { WithRelated } from "../components/related.tsx"
import { Loading, Missing, type OpenStore, WithStore } from "../components/states.tsx"
import { Unfit } from "../components/Unfit.tsx"
import { itemAtom } from "../data/atoms.ts"
import { lookOf } from "../model/look.ts"
import { editRoute, listRoute, storeRoute } from "../routes.ts"

/** When it was made and changed, and its id. */
const Details = ({ item }: { readonly item: Item }) => {
  const t = useT(StoresMessages)
  const { dateTime } = useFormatters()
  return (
    <Card padding="none">
      <dl className="flex flex-col gap-2 px-5 py-4 text-small">
        {(["createdAt", "updatedAt"] as const).map((key) => (
          <div key={key} className="flex justify-between gap-3">
            <dt className="text-tertiary">{t(`item.${key}`)}</dt>
            <dd className="text-secondary" title={dateTime(item[key])}>
              <RelativeTime at={item[key]} />
            </dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3">
          <dt className="text-tertiary">{t("item.id")}</dt>
          <dd className="flex min-w-0 items-center gap-1 text-secondary">
            <code className="truncate font-mono text-mono-sm">{item.id}</code>
            <CopyButton value={item.id} />
          </dd>
        </div>
        {item.outside === true ? (
          <div>
            <Chip tone="warning" icon={Quote} title={t("item.outsideHelp")}>
              {t("item.outside")}
            </Chip>
          </div>
        ) : null}
      </dl>
    </Card>
  )
}

const Shown = ({ store, item }: { readonly store: OpenStore; readonly item: Item }) => {
  const t = useT(StoresMessages)
  const { name, title, document, type, shapes } = store
  const [doomed, setDoomed] = useState<Doomed | null>(null)
  const target = { kind: `${StoresPlugin.id}.${name}`, id: item.id }
  const called = itemTitle(item, type, titleFieldOf(type, document))
  const look = lookOf(document)
  const sections = pageOf(type, document, widened(type, shownPaths(document), shapes))
  const paths = sections.flatMap((one) => one.fields.map(({ field }) => field))
  const sectionsOf = (aside: boolean) => (
    <WithRelated type={type} shapes={shapes} paths={paths} items={[item]}>
      {(wide, [held = item]) =>
        sections
          .filter((one) => (one.aside === true) === aside)
          .map((section, at) => <ItemSection key={at} type={wide} section={section} item={held} />)
      }
    </WithRelated>
  )
  const issues = itemIssues(type, item.values)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: {
      page: pageField.technical("item"),
      store: pageField.reference(name),
      item: pageField.reference(item.id),
    },
  })
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={called}
          documentTitle={called}
          leading={
            <KindIcon
              icon={look.icon}
              tint={look.tint}
              size={36}
              label={singularOf(name, document)}
            />
          }
          status={<ActivityBadge target={target} />}
          breadcrumb={[
            { label: t("list.title"), href: hrefOf(listRoute()) },
            { label: title, href: hrefOf(storeRoute(name)) },
          ]}
          actions={
            <>
              <ActionsMenu targets={[target]} variant="outline" align="end" />
              <Button variant="primary" icon={Pencil} href={hrefOf(editRoute(name, item.id))}>
                {t("item.edit")}
              </Button>
              <Menu
                align="end"
                aria-label={t("list.actions", { name: called })}
                trigger={
                  <IconButton icon={EllipsisVertical} label={t("list.actions", { name: called })} />
                }
                items={[
                  {
                    key: "delete",
                    label: t("delete.confirm"),
                    icon: Trash2,
                    tone: "danger",
                    onSelect: () => setDoomed({ ids: [item.id], title: called }),
                  },
                ]}
              />
            </>
          }
        />
      }
      aside={
        <>
          {sectionsOf(true)}
          <Details item={item} />
          <TargetLinks target={target} />
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-5">
        {issues.length === 0 ? null : <Unfit issues={issues} />}
        {sectionsOf(false)}
      </div>
      <WhatRanHere target={target} />
      <DeleteItems
        store={name}
        doomed={doomed}
        onClose={() => setDoomed(null)}
        onDeleted={() => navigate(storeRoute(name), { replace: true })}
      />
    </Page>
  )
}

/** The item `id` of a store, read, and what shows until it is. */
export const ReadItem = ({
  store,
  id,
  children,
}: {
  readonly store: OpenStore
  readonly id: string
  readonly children: (item: Item) => ReactNode
}) => {
  const t = useT(StoresMessages)
  const result = useAtomValue(itemAtom(`${store.name}/${id}`))
  if (AsyncResult.isFailure(result)) {
    return (
      <Page>
        <ErrorState
          title={t("store.error")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      </Page>
    )
  }
  if (!AsyncResult.isSuccess(result)) return <Loading />
  return result.value === null ? <Missing store={store} /> : children(result.value)
}

/** `/p/stores/s/:store/i/:id`: an item, arranged as its store says. */
export const ItemPage = ({ params }: PageProps) => {
  const { store: name = "", id = "" } = params
  return (
    <WithStore name={name}>
      {(store) => (
        <ReadItem store={store} id={id}>
          {(item) => <Shown store={store} item={item} />}
        </ReadItem>
      )}
    </WithStore>
  )
}
