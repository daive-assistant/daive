import { pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Form,
  FormActionBar,
  Input,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  navigate,
  useHost,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Braces, Plus, TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import {
  isStoreName,
  itemTypeOf,
  STORE_VERSION,
  type StoreDocument,
  storeIssues,
  storeNameOf,
} from "../../shared/store.ts"
import { GeneralFields, issueAt, SchemaField } from "../components/settings/GeneralFields.tsx"
import { IndexesField } from "../components/settings/IndexesField.tsx"
import { Loading, Unread } from "../components/states.tsx"
import { useLeaveGuard } from "../components/useLeaveGuard.ts"
import { itemSchemasAtom, saveStoreAtom, storesAtom } from "../data/atoms.ts"
import { storeFrom } from "../model/draft.ts"
import { listRoute, NEW_SCHEMA_ROUTE, storeRoute } from "../routes.ts"

const NOTHING: StoreDocument = {
  version: STORE_VERSION,
  title: "",
  description: "",
  singular: "",
  schema: "",
  indexes: [],
}

/** `/p/stores/new`: a schema, a name, and the store is there; the rest is arranged later. */
export const CreatePage = () => {
  const t = useT(StoresMessages)
  const text = useText()
  const host = useHost()
  const stores = useAtomValue(storesAtom)
  const schemas = useAtomValue(itemSchemasAtom)
  const catalog = useAtomValue(catalogValueAtom)
  const save = useAtomSet(saveStoreAtom, { mode: "promiseExit" })
  const [document, setDocument] = useState<StoreDocument>(NOTHING)
  // `null` while the file follows the title.
  const [typed, setTyped] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const dirty = document !== NOTHING
  useLeaveGuard(dirty && !pending)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("new") },
  })
  if (!AsyncResult.isSuccess(stores)) return <Unread />
  if (catalog === null) return <Loading />

  const schema = schemas.find((one) => one.name === document.schema)
  const type = schema === undefined ? null : itemTypeOf(schema.type)
  const name = typed ?? storeNameOf(document.title)
  const issues = storeIssues(document, type)
  const nameProblem = !isStoreName(name)
    ? t("issue.name")
    : stores.value.some((one) => one.name === name)
      ? t("refused.taken", { name })
      : undefined

  const submit = async () => {
    setAsked(true)
    if (pending || issues.length > 0 || nameProblem !== undefined) return
    setPending(true)
    setFailure(null)
    const exit = await save({ payload: { name, document, base: null } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    host.toast({
      tone: "success",
      title: StoresMessages.text("create.done", { name: document.title }),
    })
    navigate(storeRoute(name), { replace: true })
  }

  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={t("create.title")}
          documentTitle={t("create.title")}
          description={t("create.about")}
          breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      {schemas.length === 0 ? (
        <EmptyState
          size="section"
          framed
          icon={Braces}
          title={t("create.noSchema")}
          description={t("create.noSchemaHelp")}
          primary={
            <Button variant="primary" icon={Plus} href={hrefOf(NEW_SCHEMA_ROUTE)}>
              {t("fields.schemaNew")}
            </Button>
          }
        />
      ) : (
        <Form
          aria-label={t("create.title")}
          width="full"
          className="max-w-3xl"
          onSubmit={() => void submit()}
        >
          {failure === null ? null : (
            <Banner tone="danger" icon={TriangleAlert}>
              {failure}
            </Banner>
          )}
          <Card className="overflow-visible">
            <div className="flex flex-col gap-5">
              <SchemaField
                schemas={schemas}
                value={document.schema}
                help={t("fields.schemaHelp")}
                error={asked ? issueAt(issues, "schema") : undefined}
                onChange={(next) => {
                  const from = storeFrom(next, text(next.label))
                  // What I typed myself stays; what the last schema offered goes with it.
                  const before =
                    schema === undefined ? NOTHING : storeFrom(schema, text(schema.label))
                  setDocument({
                    ...document,
                    schema: from.schema,
                    indexes: from.indexes,
                    title: document.title === before.title ? from.title : document.title,
                    singular:
                      document.singular === before.singular ? from.singular : document.singular,
                  })
                }}
              />
              {type === null ? null : (
                <>
                  <GeneralFields
                    document={document}
                    onChange={setDocument}
                    issues={asked ? issues : []}
                  />
                  <Field
                    label={t("fields.name")}
                    help={t("fields.nameHelp", { name: name || "…" })}
                    error={asked || typed !== null ? nameProblem : undefined}
                  >
                    {(ids) => (
                      <Input
                        id={ids.id}
                        aria-describedby={ids.describedBy}
                        invalid={ids.invalid}
                        className="font-mono"
                        autoComplete="off"
                        spellCheck={false}
                        value={name}
                        onChange={({ target }) => setTyped(target.value.trim())}
                      />
                    )}
                  </Field>
                  <IndexesField
                    type={type}
                    value={document.indexes}
                    onChange={(indexes) => setDocument({ ...document, indexes })}
                  />
                </>
              )}
            </div>
          </Card>
          <FormActionBar
            persistent
            width="full"
            dirty={dirty}
            pending={pending}
            saveLabel={t("create.do")}
            issueCount={asked ? issues.length + (nameProblem === undefined ? 0 : 1) : 0}
            onSave={() => void submit()}
            onDiscard={() => {
              setDocument(NOTHING)
              setTyped(null)
              setAsked(false)
              setFailure(null)
            }}
            closeHref={hrefOf(listRoute())}
          />
        </Form>
      )}
    </Page>
  )
}
