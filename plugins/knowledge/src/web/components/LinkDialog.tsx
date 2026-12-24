import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Combobox, type ComboboxOption, Dialog, Field, Select, toast } from "@daive/sdk/ui"
import { causeTextOf, useTargetKindIcon } from "@daive/sdk/web"
import { RegistryContext, useAtomSet } from "@effect/atom-react"
import { Effect, Exit } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { Link2 } from "lucide-react"
import { useCallback, useContext, useMemo, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { EndInput, Ontology, Thing, ThingRow } from "../../shared/index.ts"
import { saveRelationAtom, thingsAtom, thingsKeyOf } from "../data/knowledge.ts"
import type { FoundTarget } from "../data/targets.ts"
import { NO_QUERY } from "../model/addresses.ts"
import { interleaved, kindsOf, type LinkChoice, linkChoicesOf } from "../model/thing.ts"
import { useTypeLook } from "./looks.tsx"
import { useNames } from "./useNames.ts"
import { targetOfValue, useTargetSearch, valueOfTarget } from "./useTargetSearch.ts"

/** How a relation reads from the thing I am on. */
const useWay = () => {
  const t = useT(KnowledgeMessages)
  return ({ direction, name }: Pick<LinkChoice, "direction" | "name">) =>
    t(direction === "out" ? "link.out" : "link.in", { name })
}

const THING = "thing:"
/** What was picked, as an end of the relation: a thing of the base, or one of my tools. */
const endOf = (value: string): EndInput => {
  const ref = targetOfValue(value)
  return ref === null ? { _tag: "Thing", id: value.slice(THING.length) } : { _tag: "Target", ref }
}

/** A relation of a thing: which one, then what is at its other end, in the base or in my tools. */
export const LinkDialog = ({
  thing,
  ontology,
  onClose,
}: {
  readonly thing: Thing
  readonly ontology: Ontology
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const wayOf = useWay()
  const lookOf = useTypeLook(ontology)
  const iconOf = useTargetKindIcon()
  const registry = useContext(RegistryContext)
  const searchTools = useTargetSearch()
  const save = useAtomSet(saveRelationAtom, { mode: "promiseExit" })
  const choices = useMemo(() => linkChoicesOf(ontology, thing.type), [ontology, thing.type])
  const [key, setKey] = useState<string | null>(null)
  const [end, setEnd] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const choice = choices.find((one) => one.key === key)

  const optionOf = (one: ThingRow): ComboboxOption<string> => ({
    value: `${THING}${one.id}`,
    label: one.title,
    meta: one.label ?? undefined,
    description: one.type,
    icon: lookOf(one.type).icon,
  })
  const things = async (query: string, signal: AbortSignal) => {
    if (choice === undefined) return []
    const read = (type: string | null) =>
      Effect.runPromise(
        AtomRegistry.getResult(
          registry,
          thingsAtom(thingsKeyOf({ ...NO_QUERY, words: query.trim(), type })),
          { suspendOnWaiting: true },
        ),
        { signal },
      )
    // Each type is asked by its name, but when all may be picked: the best of the others would hide its own.
    const isAny = ontology.types.every((one) => choice.types.includes(one.name))
    const found = await Promise.all((isAny ? [null] : [...new Set(choice.types)]).map(read))
    return interleaved(found.map((one) => one.things)).filter(
      (one) => one.id !== thing.id && choice.types.includes(one.type),
    )
  }
  const options = useCallback(
    async (query: string, signal: AbortSignal): Promise<ReadonlyArray<ComboboxOption<string>>> => {
      if (choice === undefined) return []
      const kinds = kindsOf(ontology, choice.types)
      const [here, there] = await Promise.all([
        things(query, signal),
        searchTools(query, new Set(kinds.keys()), signal),
      ])
      // The one I am on is not offered from my tools either.
      const held = new Set([thing.id, ...here.map((one) => one.id)])
      const missing = there.filter(({ ref }) => !held.has(`${ref.kind}:${ref.id}`))
      const optionOfTarget = ({ ref, label, title }: FoundTarget) => ({
        value: valueOfTarget(ref),
        label: title,
        meta: label === "" ? undefined : label,
        description: t("link.fromTools", { type: kinds.get(ref.kind) ?? ref.kind }),
        icon: iconOf(ref.kind),
      })
      return [
        // What I typed whole, before what only looks like it.
        ...missing.filter(({ exact }) => exact).map(optionOfTarget),
        ...here.map(optionOf),
        ...missing.filter(({ exact }) => !exact).map(optionOfTarget),
      ]
    },
    // The list is asked again for another relation, not at each render.
    [key, ontology, searchTools],
  )

  const submit = async () => {
    if (choice === undefined || end === null || saving) return
    setSaving(true)
    const me: EndInput = { _tag: "Thing", id: thing.id }
    const other = endOf(end)
    const exit = await save({
      payload:
        choice.direction === "out"
          ? { name: choice.name, from: me, to: other }
          : { name: choice.name, from: other, to: me },
    })
    setSaving(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    toast({ tone: "success", icon: Link2, title: t("link.done") })
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("link.title")}
      description={thing.title}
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
            icon={Link2}
            pending={saving}
            disabledReason={
              choice === undefined
                ? t("link.noRelation")
                : end === null
                  ? t("link.noThing")
                  : undefined
            }
            onClick={() => void submit()}
          >
            {t("link.save")}
          </Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-5">
        <Field label={t("link.relation")}>
          {(ids) => (
            <Select<string>
              id={ids.id}
              aria-describedby={ids.describedBy}
              placeholder={t("link.relationPick")}
              value={key}
              onChange={(next) => {
                setKey(next)
                setEnd(null)
                setRefusal(null)
              }}
              options={choices.map((one) => ({
                value: one.key,
                label: wayOf(one),
                description: one.description || t("link.contradicts"),
              }))}
            />
          )}
        </Field>
        <Field
          label={t("link.thing")}
          help={
            choice === undefined
              ? t("link.thingFirst")
              : t("link.thingHelp", { types: names(choice.types) })
          }
        >
          {(ids) => (
            <Combobox<string>
              key={key ?? ""}
              id={ids.id}
              aria-describedby={ids.describedBy}
              placeholder={t("link.thingPick")}
              emptyText={t("link.nothing")}
              disabled={choice === undefined}
              value={end}
              onChange={(next) => {
                setEnd(next)
                setRefusal(null)
              }}
              options={options}
            />
          )}
        </Field>
      </div>
    </Dialog>
  )
}
