import { mySchemaName, pageField, type SchemaEntry } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, PageHeader, toast } from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  hrefOf,
  navigate,
  type PageProps,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Copy, Trash2 } from "lucide-react"
import { useState } from "react"
import { useUses } from "../components/SchemaBits.tsx"
import { SchemaForm } from "../components/SchemaForm.tsx"
import {
  BrokenSchema,
  SchemaLoading,
  SchemaNotFound,
  SchemasFailed,
  useSchemaBreadcrumb,
} from "../components/SchemaStates.tsx"
import { useSchemaDock } from "../components/useSchemaDock.ts"
import { deleteSchemaAtom, mySchemasAtom, savedSchemaAtom } from "../data/schemas.ts"
import { SchemasWebMessages } from "../messages.ts"
import { LIST, newRoute } from "../model/addresses.ts"
import { draftOfSaved } from "../model/draft.ts"
import { holdersOf } from "../model/list.ts"

/** Why it could not be deleted, as the dialog says it. */
class DeleteFailed extends Error {}

/** « Delete », which asks first and says what becomes of the copies. */
const DeleteButton = ({ entry }: { readonly entry: SchemaEntry }) => {
  const t = useT(SchemasWebMessages)
  const text = useText()
  const remove = useAtomSet(deleteSchemaAtom, { mode: "promiseExit" })
  const count = holdersOf(useUses(mySchemaName(entry.name))).length
  const [asking, setAsking] = useState(false)
  const label = entry.document?.label || entry.name
  return (
    <>
      <Button variant="ghost" icon={Trash2} onClick={() => setAsking(true)}>
        {t("delete.action")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("delete.title", { label })}
        body={t("delete.body", { count })}
        confirmLabel={t("delete.action")}
        describeError={(cause) => (cause instanceof DeleteFailed ? cause.message : String(cause))}
        onConfirm={async () => {
          const exit = await remove({ payload: { name: entry.name } })
          if (Exit.isFailure(exit)) throw new DeleteFailed(text(causeTextOf(exit.cause)))
          toast({ tone: "success", icon: Trash2, title: t("delete.done", { label }) })
          navigate(LIST)
        }}
      />
    </>
  )
}

/** A file of my schemas' folder that is not one: why, with Claude beside it to fix it. */
const Broken = ({ entry }: { readonly entry: SchemaEntry }) => {
  const t = useT(SchemasWebMessages)
  const breadcrumb = useSchemaBreadcrumb()
  const dock = useSchemaDock({ _tag: "Schema", name: entry.name }, false)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={entry.name}
          documentTitle={entry.name}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          description={t("editor.broken")}
        />
      }
    >
      <BrokenSchema
        issues={entry.issues}
        file={entry.file}
        action={<DeleteButton entry={entry} />}
        failure={null}
      />
    </DockedPage>
  )
}

/** `/settings/schemas/mine/:name`: a schema of mine; `?claude=1` unfolds Claude beside it. */
const SchemaEditPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("settings.schemas.editor"),
      schema: pageField.reference(name),
    },
  })
  const t = useT(SchemasWebMessages)
  const claude = useQuery().get("claude") === "1"
  const schemas = useAtomValue(mySchemasAtom)
  const saved = useAtomValue(savedSchemaAtom)
  const all = Option.getOrNull(AsyncResult.value(schemas))
  if (all === null) {
    return AsyncResult.isFailure(schemas) ? (
      <SchemasFailed cause={schemas.cause} />
    ) : (
      <SchemaLoading />
    )
  }
  const entry = all.find((one) => one.name === name)
  if (entry === undefined) {
    return saved === name && schemas.waiting ? (
      <SchemaLoading />
    ) : (
      <SchemaNotFound why="editor.missing" />
    )
  }
  if (entry.document === null) return <Broken entry={entry} />
  return (
    <SchemaForm
      key={name}
      initial={draftOfSaved(entry.document, name, entry.digest)}
      entry={entry}
      taken={new Set(all.map((one) => one.name).filter((one) => one !== name))}
      claude={claude}
      actions={
        <>
          <DeleteButton entry={entry} />
          <Button
            variant="secondary"
            icon={Copy}
            href={hrefOf(newRoute({ from: mySchemaName(name) }))}
          >
            {t("list.duplicate")}
          </Button>
        </>
      }
    />
  )
}

export default SchemaEditPage
