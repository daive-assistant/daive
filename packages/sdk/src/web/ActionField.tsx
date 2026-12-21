import { Lock, TriangleAlert, Zap } from "lucide-react"
import { useId } from "react"
import {
  type ActionValue,
  type FixedControl,
  fixedControlOf,
  type InputOrigin,
  type InputSpec,
  inputOriginOf,
  type Launchable,
  launchableOf,
  offeredLaunchables,
  parseSubjectKey,
  startValueOf,
  subjectKey,
  type Text,
  type Value,
  withInput,
  withoutInput,
  withSubject,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import {
  Banner,
  Field,
  Input,
  IssueList,
  type LucideIcon,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "../ui/index.ts"
import { NumberValue } from "./EventConditions.tsx"
import { SdkWebMessages } from "./messages.ts"
import { useActionLooks } from "./slots.tsx"

const ORIGIN_KEYS = {
  fixed: "actionField.inputs.fixed",
  target: "actionField.inputs.fromTarget",
  default: "actionField.inputs.fromDefault",
  open: "actionField.inputs.open",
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
  const t = useT(SdkWebMessages)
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
          description={t(on ? "actionField.yes" : "actionField.no")}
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
const InputRow = <T extends ActionValue>({
  input,
  launchable,
  entities,
  action,
  onChange,
}: {
  readonly input: InputSpec
  readonly launchable: Launchable
  readonly entities: ReadonlyArray<string | null>
  readonly action: T
  readonly onChange: (next: T) => void
}) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const label = text(input.label)
  const control = fixedControlOf(input)
  const origin = inputOriginOf(input, launchable, entities, action.inputs)
  const fixed = input.name in action.inputs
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
            {t("actionField.inputs.notFixable")}
          </span>
        ) : (
          <Switch
            checked={fixed}
            onChange={(on) =>
              onChange(
                on
                  ? withInput(action, input.name, startValueOf(input, control))
                  : withoutInput(action, input.name),
              )
            }
            label={t("actionField.inputs.fix", { input: label })}
            labelHidden
            description={t("actionField.inputs.fixLabel")}
          />
        )}
      </div>
      {control === null || !fixed ? null : (
        <FixedValue
          control={control}
          value={action.inputs[input.name] ?? null}
          label={t("actionField.inputs.valueOf", { input: label })}
          onChange={(value) => onChange(withInput(action, input.name, value))}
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

/** How a kind of action looks in the list: its icon. */
export type KindLook = (kind: string) => { readonly icon: LucideIcon }

/**
 * The action an automation or a schedule launches, among those that plug onto the target of each
 * event picked (a workspace for none), then its inputs: each comes from the target or its default,
 * unless its value is fixed here. It edits what `ActionValue` holds and gives back the same shape
 * (what else the value carries is kept).
 */
export const ActionField = <T extends ActionValue>({
  value,
  onChange,
  launchables,
  failed,
  entities,
  hasEvents,
  issues,
  kindLabel,
  kindLook,
}: {
  readonly value: T
  readonly onChange: (next: T) => void
  /** Every action of the catalog; `null` while it is read. */
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly failed: boolean
  /** The kinds of entity its events happen to (`null`: none). */
  readonly entities: ReadonlyArray<string | null>
  /** Whether an event is picked: without one, its help says to pick it first. */
  readonly hasEvents: boolean
  readonly issues: ReadonlyArray<Text>
  /** The label of a kind of action, the group its actions are listed under. */
  readonly kindLabel: (kind: string) => string
  /** The look of a kind of action; the look its plugin gives (`actionLooks`) when left out. */
  readonly kindLook?: KindLook | undefined
}) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const actionLooks = useActionLooks()
  const lookOf: KindLook =
    kindLook ?? ((kind) => ({ icon: actionLooks.get(kind)?.value.icon ?? Zap }))
  const inputsId = useId()
  const offered = launchables === null ? [] : offeredLaunchables(launchables, entities)
  const chosen =
    value.subject === null || launchables === null
      ? undefined
      : launchableOf(launchables, value.subject)
  const chosenKey = value.subject === null ? null : subjectKey(value.subject)
  const options: ReadonlyArray<SelectOption<string>> = [
    ...offered.map((launchable) => ({
      value: subjectKey(launchable.subject),
      label: text(launchable.label),
      description: text(launchable.description),
      icon: lookOf(launchable.subject.kind).icon,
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
              chosen === undefined
                ? t("actionField.goneReason")
                : t("actionField.notOfferedReason"),
          },
        ]
      : []),
  ]
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          {t("actionField.failed")}
        </Banner>
      ) : null}
      <Field
        label={t("actionField.label")}
        required
        help={!hasEvents ? t("actionField.helpNoEvent") : t("actionField.help")}
      >
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={launchables === null ? null : chosenKey}
            options={options}
            disabled={launchables === null}
            invalid={issues.length > 0}
            placeholder={
              launchables === null && !failed ? t("actionField.loading") : t("actionField.pick")
            }
            onChange={(key) => {
              const subject = parseSubjectKey(key)
              if (subject === null || launchables === null) return
              onChange(withSubject(value, subject, launchableOf(launchables, subject)))
            }}
          />
        )}
      </Field>
      {launchables !== null && offered.length === 0 && hasEvents ? (
        <p className="text-small text-secondary">{t("actionField.noneOffered")}</p>
      ) : null}
      <IssueList issues={issues.map((issue, index) => <TextView key={index} text={issue} />)} />
      {chosen === undefined ? null : (
        <>
          {chosen.issues.length === 0 ? null : (
            <Banner tone="warning" icon={TriangleAlert}>
              {t("actionField.hasIssues")}
            </Banner>
          )}
          <section aria-labelledby={inputsId} className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-col">
              <h4 id={inputsId} className="text-small font-semibold text-primary">
                {t("actionField.inputs.title")}
              </h4>
              <p className="text-small text-secondary">{t("actionField.inputs.help")}</p>
            </div>
            {chosen.inputs.length === 0 ? (
              <p className="text-small text-tertiary">{t("actionField.inputs.none")}</p>
            ) : (
              <ul className="flex min-w-0 flex-col divide-y divide-subtle rounded-lg border border-subtle bg-surface">
                {chosen.inputs.map((input) => (
                  <InputRow
                    key={input.name}
                    input={input}
                    launchable={chosen}
                    entities={entities}
                    action={value}
                    onChange={onChange}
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
