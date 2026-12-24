import { type Issue, issueText, pageField, Refused } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Form, FormActionBar, KindIcon, Page, PageHeader } from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  useHost,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { type Item, itemIssues, itemTitle } from "../../shared/items.ts"
import { formOf } from "../../shared/layout.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { singularOf, titleFieldOf } from "../../shared/store.ts"
import { type FormIssues, ItemForm } from "../components/ItemForm.tsx"
import { type OpenStore, WithStore } from "../components/states.tsx"
import { Unfit } from "../components/Unfit.tsx"
import { useLeaveGuard } from "../components/useLeaveGuard.ts"
import { addItemAtom, updateItemAtom } from "../data/atoms.ts"
import { blankDraft, changesOf, type Draft } from "../model/draft.ts"
import { lookOf } from "../model/look.ts"
import { itemRoute, listRoute, storeRoute } from "../routes.ts"
import { ReadItem } from "./ItemPage.tsx"

const issuesOf = (cause: Cause.Cause<unknown>): ReadonlyArray<Issue> => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause))
  return error instanceof Refused ? (error.issues ?? []) : []
}

interface Failure {
  readonly message: ReactNode
  readonly issues: ReadonlyArray<Issue>
}

/** A new item (`item` null), or one I change: the form its store arranges. */
const Editor = ({ store, item }: { readonly store: OpenStore; readonly item: Item | null }) => {
  const t = useT(StoresMessages)
  const host = useHost()
  const { name, title, document, type } = store
  // What I read when the form opened: a save over an item that changed since is refused.
  const [base] = useState(item)
  const [start] = useState<Draft>(() => item?.values ?? blankDraft(type))
  const [values, setValues] = useState<Draft>(start)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const add = useAtomSet(addItemAtom, { mode: "promiseExit" })
  const update = useAtomSet(updateItemAtom, { mode: "promiseExit" })
  const changes = changesOf(base === null ? {} : start, values)
  const dirty = Object.keys(changesOf(start, values)).length > 0
  useLeaveGuard(dirty && !pending)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: {
      page: pageField.technical(base === null ? "new item" : "edit item"),
      store: pageField.reference(name),
      ...(base === null ? {} : { item: pageField.reference(base.id) }),
    },
  })
  const singular = singularOf(name, document)
  const called = base === null ? null : itemTitle(base, type, titleFieldOf(type, document))
  const heading =
    called === null ? t("item.new", { name: singular }) : t("item.editing", { name: called })
  const look = lookOf(document)
  const back = base === null ? storeRoute(name) : itemRoute(name, base.id)

  const submit = async () => {
    if (pending) return
    setPending(true)
    setFailure(null)
    const exit =
      base === null
        ? await add({ payload: { store: name, values: changes } })
        : Exit.map(
            await update({
              payload: { store: name, id: base.id, values: changes, base: base.updatedAt },
            }),
            () => ({ id: base.id }),
          )
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure({
        message: <TextView text={causeTextOf(exit.cause)} />,
        issues: issuesOf(exit.cause),
      })
      return
    }
    host.toast({
      tone: "success",
      title: StoresMessages.text(base === null ? "item.added" : "item.saved", { name: singular }),
    })
    navigate(itemRoute(name, exit.value.id), { replace: true })
  }

  const issues: FormIssues = Object.fromEntries(
    (failure?.issues ?? []).map((one) => [
      one.at ?? "",
      <TextView key={one.at ?? ""} text={issueText(one)} />,
    ]),
  )
  const sections = formOf(type, document)
  const placed = new Set(sections.flatMap((one) => one.fields.map(({ field }) => field)))
  // What the form does not show is wrong too: said above it, or I would search in vain.
  const elsewhere = (failure?.issues ?? []).filter(
    (one) => !placed.has((one.at ?? "").split(".")[0] ?? ""),
  )
  const unfit = base === null ? [] : itemIssues(type, base.values)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={heading}
          documentTitle={heading}
          leading={<KindIcon icon={look.icon} tint={look.tint} size={36} label={singular} />}
          breadcrumb={[
            { label: t("list.title"), href: hrefOf(listRoute()) },
            { label: title, href: hrefOf(storeRoute(name)) },
            ...(base === null || called === null
              ? []
              : [{ label: called, href: hrefOf(itemRoute(name, base.id)) }]),
          ]}
        />
      }
    >
      <Form aria-label={heading} width="full" onSubmit={() => void submit()} className="max-w-4xl">
        {failure === null && unfit.length > 0 ? <Unfit issues={unfit} /> : null}
        {elsewhere.length > 0 ? <Unfit issues={elsewhere} /> : null}
        {failure !== null && failure.issues.length === 0 ? (
          <Banner tone="danger" icon={TriangleAlert}>
            {failure.message}
          </Banner>
        ) : null}
        <ItemForm
          type={type}
          sections={sections}
          values={values}
          onChange={(field, value) => {
            setValues((now) => ({ ...now, [field]: value }))
            // What was wrong with the field was wrong with its last value.
            setFailure((now) => {
              if (now === null) return null
              const left = now.issues.filter((one) => (one.at ?? "").split(".")[0] !== field)
              return left.length === 0 ? null : { ...now, issues: left }
            })
          }}
          issues={issues}
        />
        <FormActionBar
          persistent
          width="full"
          dirty={dirty}
          saveWhenClean={base === null}
          pending={pending}
          saveLabel={base === null ? t("item.add") : t("save.do")}
          onSave={() => void submit()}
          onDiscard={() => {
            setValues(start)
            setFailure(null)
          }}
          closeHref={hrefOf(back)}
          error={failure === null ? undefined : failure.message}
        />
      </Form>
    </Page>
  )
}

/** `/p/stores/s/:store/new`. */
export const AddPage = ({ params }: PageProps) => {
  const { store: name = "" } = params
  return <WithStore name={name}>{(store) => <Editor store={store} item={null} />}</WithStore>
}

/** `/p/stores/s/:store/i/:id/edit`. */
export const EditPage = ({ params }: PageProps) => {
  const { store: name = "", id = "" } = params
  return (
    <WithStore name={name}>
      {(store) => (
        <ReadItem store={store} id={id}>
          {(item) => <Editor key={id} store={store} item={item} />}
        </ReadItem>
      )}
    </WithStore>
  )
}
