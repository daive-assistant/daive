import { type Issue, issueText, Refused, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Field,
  Form,
  FormActionBar,
  InlineNotice,
  Input,
  SchemaFields,
  Select,
  Textarea,
} from "@daive/sdk/ui"
import { causeTextOf, inputFieldsOf } from "@daive/sdk/web"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { type ReactNode, useEffect, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import {
  type Ontology,
  TEXT_MAX,
  type ThingInput,
  TITLE_MAX,
  typeNamed,
  writtenIssues,
} from "../../shared/index.ts"
import { saveThingAtom, thingFormAtom } from "../data/knowledge.ts"
import { inputsOf, isSame, mineOf, sentOf, straysOf } from "../model/thing.ts"
import { useNames } from "./useNames.ts"

const FIELDS = "fields."

/** The problems of a place, as its field says them. */
const errorAt = (issues: ReadonlyArray<Issue>, at: string): ReactNode => {
  const found = issues.filter((one) => (one.at ?? "") === at)
  return found.length === 0 ? undefined : (
    <span className="flex flex-col gap-0.5">
      {found.map((issue, i) => (
        <TextView key={i} text={issueText(issue)} />
      ))}
    </span>
  )
}

/**
 * The form of a thing, drawn from the ontology: its type, its title, its text, then the fields of
 * its type. What I typed is kept while I am elsewhere; what is saved is mine.
 */
export const ThingForm = ({
  id,
  place,
  ontology,
  initial,
  version,
  takesOver,
  onSaved,
  onClose,
}: {
  /** The thing it changes; `null` for a new one. */
  readonly id: string | null
  /** What it is kept under. */
  readonly place: string
  readonly ontology: Ontology
  readonly initial: ThingInput
  /** The write the thing was last changed by; `null` for a new one. */
  readonly version: string | null
  /** Claude wrote it: saved, it is mine. */
  readonly takesOver: boolean
  readonly onSaved: (id: string) => void
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const save = useAtomSet(saveThingAtom, { mode: "promiseExit" })
  const [stored, setStored] = useAtom(thingFormAtom(place))
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [refused, setRefused] = useState<ReadonlyArray<Issue>>([])

  const draft = stored?.draft ?? initial
  const dirty = !isSame(draft, initial)
  const type = typeNamed(ontology, draft.type)
  const sent = sentOf(ontology, draft)
  const strays = straysOf(type, draft.fields)
  const problems = writtenIssues(ontology, sent)
  const own = tried ? problems : []
  const issues = [...own, ...refused.filter((one) => !own.some((mine) => mine.at === one.at))]
  const edit = (more: Partial<ThingInput>) => {
    setStored({ draft: { ...draft, ...more }, from: stored === null ? version : stored.from })
    setRefusal(null)
    setRefused([])
  }

  // Closing the tab loses what is not saved: the browser asks. Another page of Daive keeps it.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const submit = async () => {
    if (saving) return
    setTried(true)
    if (problems.length > 0) return
    setSaving(true)
    const exit = await save({ payload: { id, thing: sent } })
    setSaving(false)
    if (Exit.isSuccess(exit)) {
      setStored(null)
      onSaved(exit.value)
      return
    }
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    setRefused(error instanceof Refused ? (error.issues ?? []) : [])
    setRefusal(causeTextOf(exit.cause))
  }
  const types = mineOf(ontology)
  return (
    <Form aria-label={t("form.label")} onSubmit={() => void submit()}>
      {stored !== null && dirty && stored.from !== version ? (
        <InlineNotice tone="waiting">{t("form.moved")}</InlineNotice>
      ) : null}
      <Field label={t("form.type")} help={type?.description} error={errorAt(issues, "type")}>
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            className="w-72"
            placeholder={t("form.typePick")}
            value={types.some((one) => one.name === draft.type) ? draft.type : null}
            onChange={(next) => edit({ type: next })}
            options={types.map((one) => ({
              value: one.name,
              label: one.name,
              description: one.description,
            }))}
          />
        )}
      </Field>
      <Field label={t("form.title")} help={t("form.titleHelp")} error={errorAt(issues, "title")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            maxLength={TITLE_MAX}
            value={draft.title}
            onChange={(event) => edit({ title: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("form.text")} help={t("form.textHelp")} error={errorAt(issues, "text")}>
        {(ids) => (
          <Textarea
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            maxLength={TEXT_MAX}
            autosize={{ minRows: 4, maxRows: 18 }}
            value={draft.text ?? ""}
            onChange={(event) => edit({ text: event.target.value })}
          />
        )}
      </Field>
      <SchemaFields
        fields={inputFieldsOf(inputsOf(type))}
        values={draft.fields}
        issues={Object.fromEntries(
          issues.flatMap((issue) =>
            issue.at?.startsWith(FIELDS)
              ? [
                  [
                    issue.at.slice(FIELDS.length),
                    <TextView key={issue.at} text={issueText(issue)} />,
                  ] as const,
                ]
              : [],
          ),
        )}
        onChange={(name, value) =>
          edit({ fields: { ...draft.fields, [name]: value as ThingInput["fields"][string] } })
        }
      />
      {strays.length === 0 ? null : (
        <InlineNotice tone="warning">{t("form.strays", { fields: names(strays) })}</InlineNotice>
      )}
      <FormActionBar
        persistent
        dirty={dirty}
        pending={saving}
        saveLabel={t(id === null ? "form.create" : "save")}
        idleHint={takesOver ? t("form.takesOver") : undefined}
        issueCount={own.length}
        error={refusal === null ? undefined : <TextView text={refusal} />}
        onSave={() => void submit()}
        onDiscard={() => {
          setStored(null)
          onClose()
        }}
        saveWhenClean={strays.length > 0}
      />
    </Form>
  )
}
