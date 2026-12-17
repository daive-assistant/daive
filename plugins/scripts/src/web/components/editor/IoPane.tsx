import {
  type Binding,
  bindingsWithInputRenamed,
  bindingsWithoutInput,
  type FieldType,
  type InputSpec,
  isRequired,
  literal,
  type OutputSpec,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, IconButton, Input, Select, Switch } from "@daive/sdk/ui"
import { Plus, X } from "lucide-react"
import { ScriptMessages } from "../../../messages.ts"
import { labelTextOf, newInput, newOutput, removeAt, replaceAt } from "../../model/draft.ts"
import { SIMPLE_TYPES, type SimpleType, simpleTypeOf } from "../../model/list.ts"
import { useTypeLabel } from "../labels.ts"
import { PaneHeading, type PaneProps, RowErrors } from "./shared.tsx"

/**
 * The type of a field: a `Select` of the simple types; a type only `script.json` can say (a list,
 * a choice, a target) shows as a select that does not open, its words in it and its reason in its
 * tooltip.
 */
const TypeField = ({
  type,
  onChange,
  id,
  label,
}: {
  readonly type: FieldType
  readonly onChange: (type: SimpleType) => void
  readonly id: string
  readonly label: string
}) => {
  const t = useT(ScriptMessages)
  const typeLabel = useTypeLabel()
  const simple = simpleTypeOf(type)
  if (simple === null) {
    const words = typeLabel(type)
    return (
      <Select
        id={id}
        size="sm"
        aria-label={label}
        title={t("editor.typeInFile", { type: words })}
        disabled
        value="file"
        onChange={() => undefined}
        options={[{ value: "file", label: words }]}
      />
    )
  }
  return (
    <Select
      id={id}
      size="sm"
      aria-label={label}
      value={simple}
      onChange={onChange}
      options={SIMPLE_TYPES.map((one) => ({ value: one, label: typeLabel(one) }))}
    />
  )
}

/**
 * One input or output on one line: its name in mono, its label, its type, "Required", ×; an
 * output's description on a line of its own under it. The issues of the line follow it.
 */
const SpecRow = <S extends InputSpec | OutputSpec>({
  spec,
  at,
  onChange,
  onRemove,
  removeLabel,
  errorAt,
  describe,
}: {
  readonly spec: S
  readonly at: string
  readonly onChange: (spec: S) => void
  readonly onRemove: () => void
  readonly removeLabel: string
  readonly errorAt: PaneProps["errorAt"]
  readonly describe: boolean
}) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const name = spec.name === "" ? t("editor.inputName") : spec.name
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,9rem)_auto_auto] items-center gap-2">
        <Input
          size="sm"
          aria-label={t("editor.inputName")}
          invalid={errorAt(`${at}.name`) !== undefined}
          className="font-mono text-tint-violet-fg"
          spellCheck={false}
          autoComplete="off"
          placeholder="iid"
          value={spec.name}
          onChange={(event) => onChange({ ...spec, name: event.target.value })}
        />
        <Input
          size="sm"
          aria-label={t("editor.labelOf", { name })}
          invalid={errorAt(`${at}.label`) !== undefined}
          placeholder={t("editor.inputLabel")}
          value={"literal" in spec.label ? spec.label.literal : text(spec.label)}
          onChange={(event) => onChange({ ...spec, label: literal(event.target.value) })}
        />
        <TypeField
          id={`${at}-type`}
          label={t("editor.typeOf", { name })}
          type={spec.type}
          onChange={(type) => onChange({ ...spec, type })}
        />
        <Switch
          checked={isRequired(spec)}
          label={<span className="text-small text-secondary">{t("editor.required")}</span>}
          onChange={(required) => onChange({ ...spec, required })}
        />
        <IconButton icon={X} size="sm" label={removeLabel} onClick={onRemove} />
      </div>
      {describe && "description" in spec ? (
        <Input
          size="sm"
          aria-label={t("editor.descriptionOf", { name })}
          invalid={errorAt(`${at}.description`) !== undefined}
          placeholder={t("editor.outputDescription")}
          value={spec.description}
          onChange={(event) => onChange({ ...spec, description: event.target.value })}
        />
      ) : null}
      <RowErrors
        errors={[
          errorAt(`${at}.name`),
          errorAt(`${at}.label`),
          errorAt(`${at}.type`),
          errorAt(`${at}.default`),
          errorAt(`${at}.description`),
        ]}
      />
    </li>
  )
}

/** The rows of a list: one bordered box, a line between rows. */
const ROWS = "flex flex-col divide-y divide-subtle rounded-lg border border-default bg-raised"

/** A label never changed follows the name. */
const followName = <S extends InputSpec | OutputSpec>(before: S, after: S): S => ({
  ...after,
  label:
    labelTextOf(before.label) === before.name && after.name !== before.name
      ? literal(after.name)
      : after.label,
})

/** What a script asks and gives: its inputs, then its outputs, a line each. */
export const IoPane = ({ draft, change, errorAt }: PaneProps) => {
  const t = useT(ScriptMessages)
  const { inputs, outputs } = draft.file
  const setInputs = (
    next: ReadonlyArray<InputSpec>,
    bindings: (current: ReadonlyArray<Binding>) => ReadonlyArray<Binding> = (same) => same,
  ) =>
    change((current) => ({
      ...current,
      file: { ...current.file, inputs: next, bindings: bindings(current.file.bindings) },
    }))
  const setOutputs = (next: ReadonlyArray<OutputSpec>) =>
    change((current) => ({ ...current, file: { ...current.file, outputs: next } }))

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2" aria-label={t("editor.inputs")}>
        <PaneHeading
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={Plus}
              onClick={() => setInputs([...inputs, newInput(inputs)])}
            >
              {t("editor.addInput")}
            </Button>
          }
        >
          {t("editor.inputs")}
        </PaneHeading>
        {inputs.length === 0 ? (
          <p className="text-small text-tertiary">{t("editor.noInputs")}</p>
        ) : (
          <ul className={ROWS}>
            {inputs.map((input, index) => (
              <SpecRow
                key={index}
                spec={input}
                at={`inputs.${index}`}
                describe={false}
                errorAt={errorAt}
                removeLabel={t("editor.removeInput", { name: input.name })}
                // What filled it from a target goes with it; a rename carries it along.
                onRemove={() =>
                  setInputs(removeAt(inputs, index), (bindings) =>
                    bindingsWithoutInput(bindings, input.name),
                  )
                }
                onChange={(spec) =>
                  setInputs(replaceAt(inputs, index, followName(input, spec)), (bindings) =>
                    bindingsWithInputRenamed(bindings, input.name, spec.name),
                  )
                }
              />
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2" aria-label={t("editor.outputs")}>
        <PaneHeading
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={Plus}
              onClick={() => setOutputs([...outputs, newOutput(outputs)])}
            >
              {t("editor.addOutput")}
            </Button>
          }
        >
          {t("editor.outputs")}
        </PaneHeading>
        {outputs.length === 0 ? (
          <p className="text-small text-tertiary">{t("editor.noOutputs")}</p>
        ) : (
          <ul className={ROWS}>
            {outputs.map((output, index) => (
              <SpecRow
                key={index}
                spec={output}
                at={`outputs.${index}`}
                describe
                errorAt={errorAt}
                removeLabel={t("editor.removeOutput", { name: output.name })}
                onRemove={() => setOutputs(removeAt(outputs, index))}
                onChange={(spec) => setOutputs(replaceAt(outputs, index, followName(output, spec)))}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
