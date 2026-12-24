import { issueText, type RecordType } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  IssueList,
  KindIcon,
  Page,
  PageHeader,
  PageNotFound,
  Skeleton,
  useDocumentTitle,
} from "@daive/sdk/ui"
import { catalogValueAtom, causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { SlidersHorizontal, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { StoresMessages } from "../../messages.ts"
import type { Shapes } from "../../shared/paths.ts"
import type { StoreEntry } from "../../shared/rpcs.ts"
import { calledBy, itemTypeOf, type StoreDocument, titleOf } from "../../shared/store.ts"
import { itemSchemasAtom, shapesAtom, storesAtom } from "../data/atoms.ts"
import { lookOf } from "../model/look.ts"
import { listRoute, settingsRoute } from "../routes.ts"

export const Loading = () => {
  const t = useT(StoresMessages)
  useDocumentTitle(t("page.loading"))
  return (
    <Page width="full">
      <div aria-busy className="flex min-h-0 flex-1 flex-col gap-4">
        <span role="status" className="sr-only">
          {t("page.loading")}
        </span>
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </Page>
  )
}

/** What is not there: a store, or an item of `store`. */
export const Missing = ({ store }: { readonly store?: OpenStore }) => {
  const t = useT(StoresMessages)
  const back =
    store === undefined
      ? { label: t("page.back"), href: hrefOf(listRoute()) }
      : { label: store.title, href: hrefOf(`${listRoute()}/s/${store.name}`) }
  return (
    <PageNotFound
      title={t(store === undefined ? "page.notFound" : "item.notFound")}
      description={t(store === undefined ? "page.notFoundHelp" : "item.notFoundHelp")}
      breadcrumb={[
        { label: t("list.title"), href: hrefOf(listRoute()) },
        ...(store === undefined ? [] : [back]),
      ]}
      back={back}
    />
  )
}

/** A store that does not open: why, that nothing of it is lost, and where I mend it. */
const Broken = ({ entry }: { readonly entry: StoreEntry }) => {
  const t = useT(StoresMessages)
  const title = titleOf(entry.name, entry.document)
  const look = lookOf(entry.document)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={title}
          documentTitle={title}
          leading={<KindIcon icon={look.icon} tint={look.tint} size={36} label={t("store.kind")} />}
          breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      <Banner
        tone="danger"
        icon={TriangleAlert}
        actions={
          entry.document === null ? undefined : (
            <Button size="sm" icon={SlidersHorizontal} href={hrefOf(settingsRoute(entry.name))}>
              {t("store.customize")}
            </Button>
          )
        }
      >
        <p className="font-medium">{t("store.broken")}</p>
        <IssueList
          className="my-1"
          issues={entry.issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
        />
        <p className="text-small text-secondary">{t("store.kept", { n: entry.count })}</p>
        <code className="break-all font-mono text-mono-sm text-secondary">{entry.file}</code>
      </Banner>
    </Page>
  )
}

/** A store its pages can show: its file, and the shape of its items. */
export interface OpenStore {
  readonly name: string
  readonly title: string
  readonly entry: StoreEntry
  /** As its file says, its items called by the label of their schema when it says no other. */
  readonly document: StoreDocument
  readonly type: RecordType
  readonly shapes: Shapes
}

export const Unread = () => {
  const t = useT(StoresMessages)
  const state = useAtomValue(storesAtom)
  return AsyncResult.isFailure(state) ? (
    <Page>
      <ErrorState title={t("list.error")} message={<TextView text={causeTextOf(state.cause)} />} />
    </Page>
  ) : (
    <Loading />
  )
}

/** What the page of the store `name` shows once it opens, and every state before. */
export const WithStore = ({
  name,
  children,
}: {
  readonly name: string
  readonly children: (store: OpenStore) => ReactNode
}) => {
  const state = useAtomValue(storesAtom)
  const schemas = useAtomValue(itemSchemasAtom)
  const shapes = useAtomValue(shapesAtom)
  const catalog = useAtomValue(catalogValueAtom)
  if (!AsyncResult.isSuccess(state)) return <Unread />
  const entry = state.value.find((one) => one.name === name)
  if (entry === undefined) return <Missing />
  const { document } = entry
  if (document === null || entry.issues.length > 0) return <Broken entry={entry} />
  const schema = schemas.find((one) => one.name === document.schema)
  const type = schema === undefined ? null : itemTypeOf(schema.type)
  // The server says it opens: the catalog of this window has not caught up yet.
  if (catalog === null || schema === undefined || type === null) return <Loading />
  return children({
    name,
    title: titleOf(name, document),
    entry,
    document: calledBy(document, schema),
    type,
    shapes,
  })
}
