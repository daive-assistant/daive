import {
  type InputSpec,
  type Launchable,
  parseSubjectKey,
  subjectKey,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Field,
  Input,
  IssueList,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { NumberValue } from "@daive/sdk/web"
import { Lock, TriangleAlert } from "lucide-react"
import { useId } from "react"
import { useKindLook } from "../../catalog/index.ts"
import { AutomationsWebMessages } from "../messages.ts"
import {
  type Editing,
  type FixedControl,
  fixedControlOf,
  type InputOrigin,
  inputOriginOf,
  launchableOf,
  offeredLaunchables,
  startValueOf,
  withInput,
  withoutInput,
  withSubject,
} from "../model/editor.ts"

const ORIGIN_KEYS = {
  fixed: "inputs.fixed",
  target: "inputs.fromTarget",
  default: "inputs.fromDefault",
  open: "inputs.open",
} as const satisfies Record<InputOrigin, string>

/** The value an input is fixed to, with the control its type asks for. */
const FixedValue = ({
  control,
  value,
  label,
  onChange,
}: {
  readonly control: FixedControl
  readonly value: Value
  readonly label: string
  readonly onChange: (value: Value) => void
}) => {
  const t = useT(AutomationsWebMessages)
  switch (control._tag) {
    case "Number":
      return (
        <NumberValue
          value={typeof value === "number" ? value : 0}
          onChange={onChange}
          label={label}
        />
      )
    case "Boolean": {
      const on = value === true
      return (
        <Switch
          checked={on}
          onChange={onChange}
          label={label}
          labelHidden
          description={t(on ? "condition.yes" : "condition.no")}
        />
      )
    }
    case "Choice":
      return (
        <Select<string>
          size="sm"
          aria-label={label}
          value={typeof value === "string" ? value : null}
          options={control.choices.map((choice) => ({ value: choice, label: choice }))}
          onChange={onChange}
          className="w-56"
        />
      )
    case "Text":
      return control.multiline ? (
        <Textarea
          aria-label={label}
          value={typeof value === "string" ? value : ""}
          autosize={{ minRows: 2, maxRows: 8 }}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          size="sm"
          aria-label={label}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          className="w-full max-w-md"
        />
      )
  }
}

/** One input of the action: where its value comes from, and its fixed value when I give one. */
const InputRow = ({
  input,
  launchable,
  entities,
  editing,
  setEditing,
}: {
  readonly input: InputSpec
  readonly launchable: Launchable
  readonly entities: ReadonlyArray<string | null>
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
}) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  const label = text(input.label)
  const control = fixedControlOf(input)
  const origin = inputOriginOf(input, launchable, entities, editing.inputs)
  const fixed = input.name in editing.inputs
  return (
    <li className="flex min-w-0 flex-col gap-2 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-small font-medium text-primary">{label}</span>
          <span className="text-[12px] text-tertiary">{t(ORIGIN_KEYS[origin])}</span>
        </div>
        {control === null ? (
          <span className="flex items-center gap-1 text-[12px] text-tertiary">
            <Lock aria-hidden className="size-3.5" />
            {t("inputs.notFixable")}
          </span>
        ) : (
          <Switch
            checked={fixed}
            onChange={(on) =>
              setEditing(
                on
                  ? withInput(editing, input.name, startValueOf(input, control))
                  : withoutInput(editing, input.name),
              )
            }
            label={t("inputs.fix", { input: label })}
            labelHidden
            description={t("inputs.fixLabel")}
          />
        )}
      </div>
      {control === null || !fixed ? null : (
        <FixedValue
          control={control}
          value={editing.inputs[input.name] ?? null}
          label={t("inputs.valueOf", { input: label })}
          onChange={(value) => setEditing(withInput(editing, input.name, value))}
        />
      )}
      {input.help === undefined ? null : (
        <p className="text-[12px] text-tertiary">
          <TextView text={input.help} />
        </p>
      )}
    </li>
  )
}

/**
 * "Launch": the action, among those that plug onto the target of each event picked (a workspace
 * for an event on none), then its inputs: each comes from the target or its default, unless I fix
 * its value here.
 */
export const ActionSection = ({
  editing,
  setEditing,
  launchables,
  failed,
  entities,
  issues,
  kindLabel,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  /** Every action of the catalog; `null` while it is read. */
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly failed: boolean
  /** The kinds of entity its events happen to (`null`: none). */
  readonly entities: ReadonlyArray<string | null>
  readonly issues: ReadonlyArray<Text>
  /** The label of a kind of action, the group its actions are listed under. */
  readonly kindLabel: (kind: string) => string
}) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  const kindLook = useKindLook()
  const inputsId = useId()
  const offered = launchables === null ? [] : offeredLaunchables(launchables, entities)
  const chosen =
    editing.subject === null || launchables === null
      ? undefined
      : launchableOf(launchables, editing.subject)
  const chosenKey = editing.subject === null ? null : subjectKey(editing.subject)
  const options: ReadonlyArray<SelectOption<string>> = [
    ...offered.map((launchable) => ({
      value: subjectKey(launchable.subject),
      label: text(launchable.label),
      description: text(launchable.description),
      icon: kindLook(launchable.subject.kind).icon,
      group: kindLabel(launchable.subject.kind),
    })),
    // The one it launches, no longer offered (gone, or not on these events): shown, not picked.
    ...(chosenKey !== null &&
    launchables !== null &&
    !offered.some((one) => subjectKey(one.subject) === chosenKey)
      ? [
          {
            value: chosenKey,
            label: chosen === undefined ? chosenKey : text(chosen.label),
            icon: TriangleAlert,
            disabledReason:
              chosen === undefined ? t("action.goneReason") : t("action.notOfferedReason"),
          },
        ]
      : []),
  ]
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          {t("action.failed")}
        </Banner>
      ) : null}
      <Field
        label={t("action.label")}
        required
        help={editing.events.length === 0 ? t("action.helpNoEvent") : t("action.help")}
      >
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={launchables === null ? null : chosenKey}
            options={options}
            disabled={launchables === null}
            invalid={issues.length > 0}
            placeholder={launchables === null && !failed ? t("action.loading") : t("action.pick")}
            onChange={(key) => {
              const subject = parseSubjectKey(key)
              if (subject === null || launchables === null) return
              setEditing(withSubject(editing, subject, launchableOf(launchables, subject)))
            }}
          />
        )}
      </Field>
      {launchables !== null && offered.length === 0 && editing.events.length > 0 ? (
        <p className="text-small text-secondary">{t("action.noneOffered")}</p>
      ) : null}
      <IssueList issues={issues.map((issue, index) => <TextView key={index} text={issue} />)} />
      {chosen === undefined ? null : (
        <>
          {chosen.issues.length === 0 ? null : (
            <Banner tone="warning" icon={TriangleAlert}>
              {t("action.hasIssues")}
            </Banner>
          )}
          <section aria-labelledby={inputsId} className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-col">
              <h4 id={inputsId} className="text-small font-semibold text-primary">
                {t("inputs.title")}
              </h4>
              <p className="text-small text-secondary">{t("inputs.help")}</p>
            </div>
            {chosen.inputs.length === 0 ? (
              <p className="text-small text-tertiary">{t("inputs.none")}</p>
            ) : (
              <ul className="flex min-w-0 flex-col divide-y divide-subtle rounded-lg border border-subtle bg-surface">
                {chosen.inputs.map((input) => (
                  <InputRow
                    key={input.name}
                    input={input}
                    launchable={chosen}
                    entities={entities}
                    editing={editing}
                    setEditing={setEditing}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
