import {
  type CheckResult,
  type Issue,
  issueText,
  type PluginSettingsState,
  Refused,
  type SettingsField,
  SettingsMessages,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  ConnectionTest,
  Field,
  type FieldDescriptor,
  FormActionBar,
  GroupLabel,
  groupFields,
  Input,
  isText,
  SchemaFields,
} from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Redacted } from "effect"
import { Lock } from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  checkPluginSettingsAtom,
  setPluginSecretAtom,
  setPluginSettingsAtom,
} from "../data/pluginSettings.ts"
import { SettingsWebMessages } from "../messages.ts"
import {
  blockingFields,
  changedValues,
  controlValue,
  draftIssues,
  EMPTY_DRAFT,
  fixedValueOf,
  isDirty,
  isFixed,
  issuesByField,
  type PluginDraft,
  pastedSecrets,
  shownValues,
  valueIssues,
} from "../model/pluginForm.ts"
import { descriptorOf } from "./descriptors.ts"
import { SecretDraftField } from "./SecretDraftField.tsx"

/** The issues of a `Refused`, by field: what the server found wrong with a save. */
const refusalIssues = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<Issue> => {
  if (Exit.isSuccess(exit)) return []
  const error = Cause.squash(exit.cause)
  return error instanceof Refused ? (error.issues ?? []) : []
}

const without = <A,>(record: Readonly<Record<string, A>>, name: string) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== name))

/** The rows of a group: a divided card. */
const Rows = ({ children }: { readonly children: ReactNode }) => (
  <div className="flex flex-col divide-y divide-subtle rounded-xl border border-default bg-raised shadow-xs [&>*]:px-4 [&>*]:py-3.5">
    {children}
  </div>
)

interface CheckState {
  readonly result: CheckResult | null
  readonly pending: boolean
  readonly error: Text | null
}

/** A fixed value in words: a choice by its label, a number with its unit, a toggle on or off. */
const useFixedText = (field: SettingsField, value: Value | undefined): string => {
  const t = useT(SettingsWebMessages)
  const text = useText()
  const shown = fixedValueOf(value)
  if (shown === null) return t("fixedEmpty")
  if (typeof shown === "boolean") return shown ? t("fixedOn") : t("fixedOff")
  if (field.type === "select") {
    const option = field.options.find((one) => one.value === shown)
    return option === undefined ? shown : text(option.label)
  }
  if (field.type === "number" && field.unit !== undefined) return `${shown} ${text(field.unit)}`
  return shown
}

/**
 * A field the project fixes (in its `daive.config.ts`): its value read only, with a lock, and
 * where to change it.
 */
const FixedField = ({
  field,
  value,
}: {
  readonly field: SettingsField
  readonly value: Value | undefined
}) => {
  const shown = useFixedText(field, value)
  const mono = field.type === "text" || field.type === "path" || field.type === "list"
  return (
    <Field
      label={<TextView text={field.label} />}
      help={
        <>
          {field.help === undefined ? null : (
            <>
              <TextView text={field.help} />{" "}
            </>
          )}
          <TextView text={SettingsMessages.text("fixedByProject")} />
        </>
      }
    >
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          readOnly
          value={shown}
          leading={<Lock aria-hidden />}
          className={mono ? "[&_input]:font-mono" : undefined}
        />
      )}
    </Field>
  )
}

/**
 * A plugin's form, drawn from its fields: its values saved together with `FormActionBar`, each
 * secret with its own [Save], "Test connection" on the saved values, which reads "Save and test"
 * and saves first while something typed, a pasted secret included, is not saved. A field the
 * project fixes shows read only, with where to change it.
 */
export const PluginForm = ({
  tab,
  children,
}: {
  readonly tab: PluginSettingsState
  /** What follows the fields on the tab (its files), above the save bar. */
  readonly children?: ReactNode
}) => {
  const t = useT(SettingsWebMessages)
  const text = useText()
  const f = useFormatters()
  const saveValues = useAtomSet(setPluginSettingsAtom, { mode: "promiseExit" })
  const saveSecret = useAtomSet(setPluginSecretAtom, { mode: "promiseExit" })
  const runCheck = useAtomSet(checkPluginSettingsAtom, { mode: "promiseExit" })

  const [draft, setDraft] = useState<PluginDraft>(EMPTY_DRAFT)
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const [refused, setRefused] = useState<Readonly<Record<string, Text>>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<Text | null>(null)
  const [secretSaving, setSecretSaving] = useState<string | null>(null)
  const [secretErrors, setSecretErrors] = useState<Readonly<Record<string, Text>>>({})
  const [check, setCheck] = useState<CheckState>({ result: null, pending: false, error: null })

  const plugin = tab.plugin
  const values = shownValues(tab, draft)
  const issues: Readonly<Record<string, Text>> = {
    ...draftIssues(tab, draft, touched),
    ...refused,
    ...secretErrors,
  }
  const dirty = isDirty(tab, draft)
  const valuesDirty = Object.keys(changedValues(tab, draft)).length > 0

  const touch = (names: Iterable<string>) => setTouched((before) => new Set([...before, ...names]))

  /**
   * A field the check reads changed: its last result describes values no longer in the form, so
   * it goes. The plugin does not say which fields its check reads: any field counts.
   */
  const forgetCheck = () => setCheck((before) => ({ ...before, result: null, error: null }))

  const change = (name: string, raw: unknown) => {
    setDraft((before) => ({ ...before, values: { ...before.values, [name]: controlValue(raw) } }))
    setRefused((before) => without(before, name))
    setSaveError(null)
    forgetCheck()
    touch([name])
  }

  const paste = (name: string, value: string) => {
    setDraft((before) => ({ ...before, secrets: { ...before.secrets, [name]: value } }))
    setSecretErrors((before) => without(before, name))
    forgetCheck()
  }

  /** Saves one pasted secret; false, with its reason under the field, when refused. */
  const storeSecret = async (name: string): Promise<boolean> => {
    const value = draft.secrets[name] ?? ""
    setSecretSaving(name)
    const exit = await saveSecret({ payload: { plugin, name, value: Redacted.make(value) } })
    setSecretSaving(null)
    if (Exit.isSuccess(exit)) {
      setDraft((before) => ({ ...before, secrets: without(before.secrets, name) }))
      setSecretErrors((before) => without(before, name))
      return true
    }
    const [first] = refusalIssues(exit)
    const reason = first === undefined ? failureTextOf(exit) : issueText(first)
    setSecretErrors((before) => ({
      ...before,
      [name]: reason ?? SettingsWebMessages.text("secretSaveFailed"),
    }))
    return false
  }

  /** Saves the values typed, then each secret pasted; false when something was refused. */
  const saveAll = async (): Promise<boolean> => {
    touch(tab.fields.map((field) => field.name))
    if (Object.keys(valueIssues(tab, draft)).length > 0) {
      setSaveError(SettingsWebMessages.text("fixFirst"))
      return false
    }
    setSaving(true)
    setSaveError(null)
    const patch = changedValues(tab, draft)
    if (Object.keys(patch).length > 0) {
      const exit = await saveValues({ payload: { plugin, values: patch } })
      if (Exit.isFailure(exit)) {
        setRefused(issuesByField(refusalIssues(exit)))
        setSaveError(failureTextOf(exit))
        setSaving(false)
        return false
      }
      setDraft((before) => ({ ...before, values: {} }))
      setRefused({})
    }
    let stored = true
    for (const [name] of pastedSecrets(draft)) stored = (await storeSecret(name)) && stored
    setSaving(false)
    return stored
  }

  const discard = () => {
    setDraft(EMPTY_DRAFT)
    setTouched(new Set())
    setRefused({})
    setSecretErrors({})
    setSaveError(null)
  }

  const test = async () => {
    setCheck((before) => ({ ...before, pending: true, error: null }))
    if (dirty && !(await saveAll())) {
      setCheck((before) => ({ ...before, pending: false }))
      return
    }
    const exit = await runCheck({ payload: { plugin } })
    setCheck((before) =>
      Exit.isSuccess(exit)
        ? { result: exit.value, pending: false, error: null }
        : { result: before.result, pending: false, error: failureTextOf(exit) },
    )
  }

  const blocking = blockingFields(tab, draft)
  const checkBlocked =
    blocking.length === 0
      ? undefined
      : t("checkNeeds", { fields: f.list(blocking.map((label) => text(label))) })

  const renderField = (descriptor: FieldDescriptor) => {
    const name = descriptor.name
    const field = tab.fields.find((one) => one.name === name)
    if (field === undefined) return null
    if (isFixed(tab, name)) return <FixedField key={name} field={field} value={tab.values[name]} />
    if (descriptor.kind !== "secret") {
      return (
        <SchemaFields
          key={name}
          fields={[{ ...descriptor, group: undefined }]}
          values={values}
          onChange={change}
          issues={Object.fromEntries(
            Object.entries(issues).map(([one, issue]) => [
              one,
              <TextView key={one} text={issue} />,
            ]),
          )}
        />
      )
    }
    const status = tab.secrets[name] ?? { set: false, hint: null, updatedAt: null }
    const issue = issues[name]
    return (
      <Field
        key={name}
        label={<TextView text={field.label} />}
        required={descriptor.required}
        help={field.help === undefined ? undefined : <TextView text={field.help} />}
        error={issue === undefined ? undefined : <TextView text={issue} />}
      >
        {(ids) => (
          <SecretDraftField
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            status={status}
            draft={draft.secrets[name] ?? ""}
            onDraftChange={(value) => paste(name, value)}
            pending={secretSaving === name}
            onSave={async () => {
              if (!(await storeSecret(name))) throw new Error("refused")
            }}
            onClear={async () => {
              const exit = await saveSecret({ payload: { plugin, name, value: null } })
              if (Exit.isFailure(exit)) throw new Error("refused")
              forgetCheck()
            }}
            clearTitle={t("clearSecretTitle", { name: text(field.label) })}
          />
        )}
      </Field>
    )
  }

  const groups = groupFields(tab.fields.map(descriptorOf))
  const connectionTest = tab.hasCheck ? (
    <div className="mt-2 flex flex-col gap-2">
      <ConnectionTest
        result={check.result}
        pending={check.pending}
        dirty={dirty}
        runLabel={dirty ? t("saveAndTest") : t("testConnection")}
        onRun={() => void test()}
        disabledReason={checkBlocked}
      />
      {check.error === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={check.error} />
        </p>
      )}
    </div>
  ) : null
  return (
    <div className={`flex flex-col gap-8 ${valuesDirty ? "pb-4" : ""}`}>
      {/* Groups: an uppercase label ("Connection" for the fields of no section), a card. */}
      {groups.map((group, index) => {
        const id = `settings-${plugin}-${index}`
        return (
          <section key={group.key} className="flex flex-col gap-2" aria-labelledby={id}>
            <GroupLabel as="h2" id={id}>
              {/* "Connection" only where a connection is tested; else plainly its settings. */}
              {group.title === undefined ? (
                tab.hasCheck ? (
                  t("connection")
                ) : (
                  t("pluginSettingsGroup")
                )
              ) : isText(group.title) ? (
                <TextView text={group.title} />
              ) : (
                group.title
              )}
            </GroupLabel>
            <Rows>{group.fields.map(renderField)}</Rows>
            {/* The test right under the connection it tests, never at the foot, under the bar. */}
            {index === 0 ? connectionTest : null}
          </section>
        )
      })}
      {children}
      {/* Only with unsaved changes: a secret keeps its own [Save]. Its room is kept below the
          last field, so that it never covers it. */}
      <FormActionBar
        width="full"
        dirty={valuesDirty}
        onSave={() => void saveAll()}
        onDiscard={discard}
        pending={saving}
        error={saveError === null ? undefined : <TextView text={saveError} />}
      />
    </div>
  )
}
