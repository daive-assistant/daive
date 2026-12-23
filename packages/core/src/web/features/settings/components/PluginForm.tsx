import {
  type CheckResult,
  type Issue,
  type PluginSettingsState,
  Refused,
  type SecretStatus,
  type SettingsField,
  SettingsMessages,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  ConfirmDialog,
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
import { Cause, Exit } from "effect"
import { Lock } from "lucide-react"
import { type ReactNode, useState } from "react"
import { checkPluginSettingsAtom, setPluginSettingsAtom } from "../data/pluginSettings.ts"
import { SettingsWebMessages } from "../messages.ts"
import {
  addedOrigins,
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
  sentToOf,
  shownValues,
  valueIssues,
} from "../model/pluginForm.ts"
import { descriptorOf } from "./descriptors.ts"
import { SecretStatusField } from "./SecretStatusField.tsx"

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

const UNSET: SecretStatus = { state: "unset", updatedAt: null, waiting: null, problem: null }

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
 * secret by its status, "Test connection" on the saved values, which reads "Save and test" and
 * saves first while something typed is not saved. A field the project fixes shows read only, with
 * where to change it.
 */
export const PluginForm = ({ tab }: { readonly tab: PluginSettingsState }) => {
  const t = useT(SettingsWebMessages)
  const text = useText()
  const f = useFormatters()
  const saveValues = useAtomSet(setPluginSettingsAtom, { mode: "promiseExit" })
  const runCheck = useAtomSet(checkPluginSettingsAtom, { mode: "promiseExit" })

  const [draft, setDraft] = useState<PluginDraft>(EMPTY_DRAFT)
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const [refused, setRefused] = useState<Readonly<Record<string, Text>>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<Text | null>(null)
  const [check, setCheck] = useState<CheckState>({ result: null, pending: false, error: null })
  /** The origins a save waits my confirmation to trust. */
  const [trusting, setTrusting] = useState<ReadonlyArray<string>>([])

  const plugin = tab.plugin
  const values = shownValues(tab, draft)
  const issues: Readonly<Record<string, Text>> = {
    ...draftIssues(tab, draft, touched),
    ...refused,
  }
  const dirty = isDirty(tab, draft)

  const touch = (names: Iterable<string>) => setTouched((before) => new Set([...before, ...names]))

  /**
   * A field the check reads changed: its last result describes values no longer in the form, so
   * it goes. The plugin does not say which fields its check reads: any field counts.
   */
  const forgetCheck = () => setCheck((before) => ({ ...before, result: null, error: null }))

  const change = (name: string, raw: unknown) => {
    setDraft((before) => ({ ...before, [name]: controlValue(raw) }))
    setRefused((before) => without(before, name))
    setSaveError(null)
    forgetCheck()
    touch([name])
  }

  /** Saves the values typed; false when something was refused. */
  const saveAll = async (confirmed = false): Promise<boolean> => {
    touch(tab.fields.map((field) => field.name))
    if (Object.keys(valueIssues(tab, draft)).length > 0) {
      setSaveError(SettingsWebMessages.text("fixFirst"))
      return false
    }
    const patch = changedValues(tab, draft)
    const added = confirmed ? [] : addedOrigins(tab, patch)
    if (added.length > 0) {
      setTrusting(added)
      return false
    }
    setSaving(true)
    setSaveError(null)
    if (Object.keys(patch).length > 0) {
      const exit = await saveValues({ payload: { plugin, values: patch } })
      if (Exit.isFailure(exit)) {
        setRefused(issuesByField(refusalIssues(exit)))
        setSaveError(failureTextOf(exit))
        setSaving(false)
        return false
      }
      setDraft(EMPTY_DRAFT)
      setRefused({})
    }
    setSaving(false)
    return true
  }

  const discard = () => {
    setDraft(EMPTY_DRAFT)
    setTouched(new Set())
    setRefused({})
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
    const status = tab.secrets[name] ?? UNSET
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
          <SecretStatusField
            id={ids.id}
            aria-describedby={ids.describedBy}
            plugin={plugin}
            name={name}
            status={status}
            to={sentToOf(tab, draft, name)}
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
    <div className={`flex flex-col gap-8 ${dirty ? "pb-4" : ""}`}>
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
      {/* Only with unsaved changes. Its room is kept below the last field, so that it never
          covers it. */}
      <ConfirmDialog
        open={trusting.length > 0}
        onOpenChange={(open) => {
          if (!open) setTrusting([])
        }}
        title={t("trust.title", { count: trusting.length })}
        body={t("trust.body", { origins: f.list(trusting) })}
        confirmLabel={t("trust.confirm")}
        onConfirm={async () => {
          await saveAll(true)
          setTrusting([])
        }}
      />
      <FormActionBar
        width="full"
        dirty={dirty}
        onSave={() => void saveAll()}
        onDiscard={discard}
        pending={saving}
        error={saveError === null ? undefined : <TextView text={saveError} />}
      />
    </div>
  )
}
