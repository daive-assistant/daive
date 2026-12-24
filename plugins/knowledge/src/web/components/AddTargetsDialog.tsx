import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Combobox, Dialog, Field, toast } from "@daive/sdk/ui"
import { causeTextOf, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback, useMemo, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology } from "../../shared/index.ts"
import { addTargetsAtom } from "../data/knowledge.ts"
import { kindsOf } from "../model/thing.ts"
import { useNames } from "./useNames.ts"
import { targetOfValue, useTargetSearch, valueOfTarget } from "./useTargetSearch.ts"

/** Things of my tools brought in the base as they are, before anything is related to them. */
export const AddTargetsDialog = ({
  ontology,
  onClose,
}: {
  readonly ontology: Ontology
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const iconOf = useTargetKindIcon()
  const search = useTargetSearch()
  const add = useAtomSet(addTargetsAtom, { mode: "promiseExit" })
  const kinds = useMemo(
    () =>
      kindsOf(
        ontology,
        ontology.types.map((one) => one.name),
      ),
    [ontology],
  )
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const options = useCallback(
    async (query: string, signal: AbortSignal) =>
      (await search(query, new Set(kinds.keys()), signal)).map(({ ref, label, title }) => ({
        value: valueOfTarget(ref),
        label: title,
        meta: label === "" ? undefined : label,
        description: kinds.get(ref.kind),
        icon: iconOf(ref.kind),
      })),
    [search, kinds],
  )
  const submit = async () => {
    if (saving || picked.length === 0) return
    setSaving(true)
    const exit = await add({
      payload: {
        refs: picked.flatMap((one) => {
          const ref = targetOfValue(one)
          return ref === null ? [] : [ref]
        }),
      },
    })
    setSaving(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    toast({ tone: "success", title: t("bring.done", { count: exit.value }) })
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("bring.title")}
      description={t("bring.help")}
      footerStatus={
        refusal === null ? undefined : (
          <span role="alert" className="text-small text-danger">
            <TextView text={refusal} />
          </span>
        )
      }
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button
            variant="primary"
            pending={saving}
            disabledReason={picked.length === 0 ? t("bring.none") : undefined}
            onClick={() => void submit()}
          >
            {t("bring.save")}
          </Button>
        </>
      }
    >
      <Field
        label={t("bring.what")}
        help={t("bring.whatHelp", { types: names([...kinds.values()]) })}
      >
        {(ids) => (
          <Combobox<string>
            multiple
            id={ids.id}
            aria-describedby={ids.describedBy}
            placeholder={t("link.thingPick")}
            emptyText={t("link.nothing")}
            value={picked}
            onChange={setPicked}
            options={options}
          />
        )}
      </Field>
    </Dialog>
  )
}
