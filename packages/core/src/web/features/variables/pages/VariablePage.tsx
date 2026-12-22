import { pageField, type VariableEntry } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, toast } from "@daive/sdk/ui"
import { causeTextOf, navigate, type PageProps, usePageContext } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import { Users, useUsers } from "../components/VariableBits.tsx"
import { VariableForm } from "../components/VariableForm.tsx"
import {
  BrokenVariable,
  VariableLoading,
  VariableNotFound,
  VariablesFailed,
} from "../components/VariableStates.tsx"
import { deleteVariableAtom, savedVariableAtom, variablesAtom } from "../data/variables.ts"
import { VariablesWebMessages } from "../messages.ts"
import { draftOfNew, draftOfSaved } from "../model/draft.ts"
import { LIST } from "../model/list.ts"

/** Why it could not be deleted, as the dialog says it. */
class DeleteFailed extends Error {}

/** « Delete », which asks first and lists what will no longer start. */
const DeleteButton = ({ entry }: { readonly entry: VariableEntry }) => {
  const t = useT(VariablesWebMessages)
  const text = useText()
  const remove = useAtomSet(deleteVariableAtom, { mode: "promiseExit" })
  const users = useUsers(entry.name)
  const [asking, setAsking] = useState(false)
  const { name } = entry
  return (
    <>
      <Button variant="ghost" icon={Trash2} onClick={() => setAsking(true)}>
        {t("delete.action")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("delete.title", { name })}
        body={
          users === null ? (
            t("delete.unknown")
          ) : users.length === 0 ? (
            t("delete.unused")
          ) : (
            <div className="flex flex-col gap-2">
              <p>{t("delete.used")}</p>
              <Users users={users} />
            </div>
          )
        }
        confirmLabel={t("delete.action")}
        describeError={(cause) => (cause instanceof DeleteFailed ? cause.message : String(cause))}
        onConfirm={async () => {
          const exit = await remove({ payload: { name } })
          if (Exit.isFailure(exit)) throw new DeleteFailed(text(causeTextOf(exit.cause)))
          toast({ tone: "success", icon: Trash2, title: t("delete.done", { name }) })
          navigate(LIST)
        }}
      />
    </>
  )
}

/** `/settings/variables/new`, and `/settings/variables/v/:name`: the editor of one variable. */
const VariablePage = ({ params }: PageProps) => {
  const name = params.name ?? null
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("settings.variables.editor"),
      variable: name === null ? pageField.technical("new") : pageField.reference(name),
    },
  })
  const variables = useAtomValue(variablesAtom)
  const saved = useAtomValue(savedVariableAtom)
  const all = Option.getOrNull(AsyncResult.value(variables))
  if (all === null) {
    return AsyncResult.isFailure(variables) ? (
      <VariablesFailed cause={variables.cause} />
    ) : (
      <VariableLoading />
    )
  }
  const taken = all.map((one) => one.name).filter((one) => one !== name)
  if (name === null) {
    return <VariableForm key="new" initial={draftOfNew()} entry={null} taken={taken} />
  }
  const entry = all.find((one) => one.name === name)
  if (entry === undefined) {
    return saved === name && variables.waiting ? <VariableLoading /> : <VariableNotFound />
  }
  if (entry.document === null) {
    return <BrokenVariable entry={entry} action={<DeleteButton entry={entry} />} />
  }
  return (
    <VariableForm
      key={name}
      initial={draftOfSaved(entry.document, name, entry.digest)}
      entry={entry}
      taken={taken}
      actions={<DeleteButton entry={entry} />}
    />
  )
}

export default VariablePage
