import { issueText, pageField, type RecordType } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Card,
  Form,
  FormActionBar,
  IssueList,
  KindIcon,
  Page,
  PageHeader,
  Tabs,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  navigate,
  oneOfParam,
  type PageProps,
  type QueryCodec,
  useHost,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  FileText,
  LayoutList,
  RotateCcw,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  TriangleAlert,
  Wand2,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { formOf, known, listOf, pageOf, shownPaths } from "../../shared/layout.ts"
import { type Shapes, widened } from "../../shared/paths.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { EVERYTHING } from "../../shared/query.ts"
import type { StoreEntry } from "../../shared/rpcs.ts"
import {
  calledBy,
  itemTypeOf,
  type StoreDocument,
  storeIssues,
  titleFieldOf,
  titleOf,
} from "../../shared/store.ts"
import { DeleteStore } from "../components/DeleteDialogs.tsx"
import { ItemForm } from "../components/ItemForm.tsx"
import { ItemsCards, ItemsTable } from "../components/ItemsList.tsx"
import { ItemSection } from "../components/ItemView.tsx"
import { WithRelated } from "../components/related.tsx"
import { GeneralFields, issueAt, SchemaField } from "../components/settings/GeneralFields.tsx"
import { ListEditor } from "../components/settings/ListEditor.tsx"
import { SectionsEditor } from "../components/settings/SectionsEditor.tsx"
import { Loading, Missing, Unread } from "../components/states.tsx"
import { useLeaveGuard } from "../components/useLeaveGuard.ts"
import {
  itemSchemasAtom,
  itemsAtom,
  itemsKey,
  saveStoreAtom,
  shapesAtom,
  storesAtom,
} from "../data/atoms.ts"
import { sampleItem } from "../model/draft.ts"
import { lookOf } from "../model/look.ts"
import { listRoute, settingsRoute, storeRoute } from "../routes.ts"

const TABS = ["general", "list", "form", "page"] as const
type Tab = (typeof TABS)[number]

const TAB_ICONS = {
  general: SlidersHorizontal,
  list: LayoutList,
  form: SquarePen,
  page: FileText,
} as const

const tabCodec: QueryCodec<Tab> = {
  decode: (params) => oneOfParam(params, "tab", TABS) ?? "general",
  encode: (tab) => (tab === "general" ? "" : `?tab=${tab}`),
}

/** The items a preview shows: some of mine, else a made-up one. */
const PREVIEWED = { ...EVERYTHING, limit: 4 }

/** What I arrange as it will show, on items of mine: looked at, never clicked. */
const Preview = ({
  name,
  tab,
  type,
  shapes,
  document,
}: {
  readonly name: string
  readonly tab: Exclude<Tab, "general">
  readonly type: RecordType
  readonly shapes: Shapes
  readonly document: StoreDocument
}) => {
  const t = useT(StoresMessages)
  const result = useAtomValue(itemsAtom(itemsKey(name, PREVIEWED)))
  const [made] = useState(() => Date.now())
  const mine = AsyncResult.isSuccess(result) ? result.value.items : []
  const items = mine.length > 0 ? mine : [sampleItem(type, made)]
  const first = items[0] ?? sampleItem(type, made)
  const wide = widened(type, shownPaths(document), shapes)
  const layout = listOf(type, document, wide)
  const View = layout.layout === "cards" ? ItemsCards : ItemsTable
  const sections = pageOf(type, document, wide)
  return (
    <section
      aria-label={t("preview.title")}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-dashed border-default bg-sunken p-4 @4xl:sticky @4xl:top-4"
    >
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-label font-medium text-primary">{t("preview.title")}</span>
        <span className="text-caption text-tertiary">
          {t(mine.length > 0 ? "preview.mine" : "preview.example")}
        </span>
      </p>
      <div inert className="@container min-w-0">
        {tab === "list" ? (
          <WithRelated type={type} shapes={shapes} paths={layout.columns} items={items}>
            {(shown, held) => (
              <View
                store={name}
                type={shown}
                titleField={titleFieldOf(type, document)}
                columns={layout.columns}
                items={held}
                label={t("preview.title")}
              />
            )}
          </WithRelated>
        ) : tab === "form" ? (
          <ItemForm
            type={type}
            sections={formOf(type, document)}
            values={first.values}
            onChange={() => {}}
          />
        ) : (
          <WithRelated
            type={type}
            shapes={shapes}
            paths={sections.flatMap((one) => one.fields.map(({ field }) => field))}
            items={[first]}
          >
            {(shown, [item = first]) => (
              <div className="flex flex-col gap-4 @md:flex-row @md:items-start">
                {[false, true].map((aside) => {
                  const held = sections.filter((one) => (one.aside === true) === aside)
                  return held.length === 0 ? null : (
                    <div
                      key={String(aside)}
                      className={`flex min-w-0 flex-col gap-4 ${aside ? "@md:w-2/5 @md:shrink-0" : "flex-1"}`}
                    >
                      {held.map((section, at) => (
                        <ItemSection key={at} type={shown} section={section} item={item} />
                      ))}
                    </div>
                  )
                })}
              </div>
            )}
          </WithRelated>
        )}
      </div>
    </section>
  )
}

/** Whether a layout is mine or follows the schema, and the way back. */
const Automatic = ({ mine, onReset }: { readonly mine: boolean; readonly onReset: () => void }) => {
  const t = useT(StoresMessages)
  return mine ? (
    <p className="flex flex-wrap items-center justify-between gap-2 text-small text-secondary">
      {t("arrange.mine")}
      <Button size="sm" variant="ghost" icon={RotateCcw} onClick={onReset}>
        {t("arrange.reset")}
      </Button>
    </p>
  ) : (
    <p className="flex items-center gap-2 text-small text-secondary">
      <Wand2 aria-hidden className="size-4 shrink-0 text-accent" />
      {t("arrange.automatic")}
    </p>
  )
}

const Settings = ({
  entry,
  saved,
}: {
  readonly entry: StoreEntry
  readonly saved: StoreDocument
}) => {
  const t = useT(StoresMessages)
  const host = useHost()
  const { name } = entry
  const schemas = useAtomValue(itemSchemasAtom)
  const save = useAtomSet(saveStoreAtom, { mode: "promiseExit" })
  const [tab] = useRouteQuery(tabCodec)
  // What the draft was made from: a save over a file that changed since is refused.
  const [base, setBase] = useState({ document: saved, digest: entry.digest })
  const [document, setDocument] = useState(saved)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const [deleting, setDeleting] = useState<StoreEntry | null>(null)
  const dirty = JSON.stringify(document) !== JSON.stringify(base.document)
  // Untouched, the form is the file: it follows a change from elsewhere, my own save included.
  if (!dirty && entry.digest !== base.digest) {
    setBase({ document: saved, digest: entry.digest })
    setDocument(saved)
  }
  useLeaveGuard(dirty && !pending)
  const schema = schemas.find((one) => one.name === document.schema)
  const shapes = useAtomValue(shapesAtom)
  const type = schema === undefined ? null : itemTypeOf(schema.type)
  // As it shows: its items called by the label of the schema while I say no other field.
  const shown = schema === undefined ? document : calledBy(document, schema)
  const wide = type === null ? null : widened(type, shownPaths(document), shapes)
  const issues = storeIssues(document, type)
  const title = titleOf(name, saved)
  const look = lookOf(document)

  const submit = async () => {
    if (pending || issues.length > 0) return
    setPending(true)
    setFailure(null)
    const exit = await save({ payload: { name, document, base: base.digest } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    // The file is what I typed: its new digest comes with the next read of my stores.
    setBase((now) => ({ ...now, document }))
    host.toast({
      tone: "success",
      title: StoresMessages.text("save.saved", { name: titleOf(name, document) }),
    })
  }
  const without = (key: "list" | "form" | "page") => {
    const { [key]: _gone, ...rest } = document
    setDocument(rest)
  }

  const editor =
    type === null || wide === null || tab === "general" ? null : tab === "list" ? (
      <>
        <Automatic mine={document.list !== undefined} onReset={() => without("list")} />
        <ListEditor
          type={type}
          shapes={shapes}
          document={document}
          layout={listOf(type, shown, wide)}
          title={titleFieldOf(type, shown)}
          onChange={setDocument}
        />
      </>
    ) : (
      <>
        <Automatic mine={document[tab] !== undefined} onReset={() => without(tab)} />
        <SectionsEditor
          type={type}
          shapes={shapes}
          what={tab}
          sections={
            document[tab] === undefined
              ? (tab === "form" ? formOf : pageOf)(type, shown)
              : known(tab === "form" ? type : wide, document[tab] ?? [])
          }
          onChange={(sections) => setDocument({ ...document, [tab]: sections })}
        />
      </>
    )

  return (
    <Page
      width="full"
      header={
        <PageHeader
          size="detail"
          title={t("settings.title", { name: title })}
          documentTitle={t("settings.title", { name: title })}
          leading={<KindIcon icon={look.icon} tint={look.tint} size={36} label={t("store.kind")} />}
          breadcrumb={[
            { label: t("list.title"), href: hrefOf(listRoute()) },
            { label: title, href: hrefOf(storeRoute(name)) },
          ]}
          toolbar={
            <Tabs
              aria-label={t("settings.tabs")}
              value={tab}
              items={TABS.map((one) => ({
                value: one,
                label: t(`settings.${one}`),
                icon: TAB_ICONS[one],
                href: hrefOf(settingsRoute(name, one === "general" ? undefined : one)),
              }))}
            />
          }
        />
      }
    >
      <Form
        aria-label={t("settings.title", { name: title })}
        width="full"
        onSubmit={() => void submit()}
      >
        {failure === null ? null : (
          <Banner tone="danger" icon={TriangleAlert}>
            {failure}
          </Banner>
        )}
        {issues.length === 0 || tab === "general" ? null : (
          <Banner tone="danger" icon={TriangleAlert}>
            <IssueList
              issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
            />
          </Banner>
        )}
        {tab === "general" || type === null ? (
          <div className="flex max-w-3xl flex-col gap-6">
            <Card className="overflow-visible">
              <div className="flex flex-col gap-5">
                <GeneralFields document={document} onChange={setDocument} issues={issues} />
                <SchemaField
                  schemas={schemas}
                  value={document.schema}
                  help={t("fields.schemaHelp")}
                  error={issueAt(issues, "schema")}
                  onChange={(next) => setDocument({ ...document, schema: next.name })}
                />
                {document.schema !== saved.schema && entry.count > 0 ? (
                  <Banner tone="warning" icon={TriangleAlert}>
                    {t("settings.otherSchema", { n: entry.count })}
                  </Banner>
                ) : null}
              </div>
            </Card>
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-heading font-semibold text-primary">{t("settings.files")}</h2>
                  <p className="text-small text-secondary">{t("settings.filesHelp")}</p>
                  <code className="break-all font-mono text-mono-sm text-secondary">
                    {entry.file}
                  </code>
                </div>
                <Button variant="danger" icon={Trash2} onClick={() => setDeleting(entry)}>
                  {t("delete.storeConfirm")}
                </Button>
              </div>
            </Card>
          </div>
        ) : (
          <div className="grid items-start gap-6 @4xl:grid-cols-[22rem_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-5">{editor}</div>
            <Preview name={name} tab={tab} type={type} shapes={shapes} document={shown} />
          </div>
        )}
        <FormActionBar
          persistent
          width="full"
          dirty={dirty}
          pending={pending}
          issueCount={issues.length}
          onSave={() => void submit()}
          onDiscard={() => {
            setDocument(base.document)
            setFailure(null)
          }}
          closeHref={hrefOf(storeRoute(name))}
        />
      </Form>
      <DeleteStore
        entry={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => navigate(listRoute(), { replace: true })}
      />
    </Page>
  )
}

/** `/p/stores/s/:store/settings`: what a store is, and how its list, its form and its page show. */
export const SettingsPage = ({ params }: PageProps) => {
  const { store: name = "" } = params
  const state = useAtomValue(storesAtom)
  const catalog = useAtomValue(catalogValueAtom)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("settings"), store: pageField.reference(name) },
  })
  if (!AsyncResult.isSuccess(state)) return <Unread />
  if (catalog === null) return <Loading />
  const entry = state.value.find((one) => one.name === name)
  return entry === undefined || entry.document === null ? (
    <Missing />
  ) : (
    <Settings key={name} entry={entry} saved={entry.document} />
  )
}
