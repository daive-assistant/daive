import { Plus, TriangleAlert, X } from "lucide-react"
import {
  type FieldType,
  type Issue,
  isRequired,
  issueText,
  type OutputForm,
  type OutputSpec,
  TEXT_OUTPUT,
  textOutputSpec,
} from "../contracts/index.ts"
import { literal } from "../i18n/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import {
  Banner,
  Button,
  Field,
  IconButton,
  Input,
  RadioGroup,
  Select,
  Switch,
} from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { OutputView } from "./OutputView.tsx"
import { sampleOutputsOf } from "./output.ts"

/** The types an output's row offers; another (a choice, a record) shows as set in the file. */
const OUTPUT_TYPES = [
  "string",
  "text",
  "markdown",
  "number",
  "boolean",
  "date",
  "url",
  "list",
] as const
type OutputType = (typeof OUTPUT_TYPES)[number]

const typeOfChoice = (choice: OutputType): FieldType =>
  choice === "list" ? { list: "string" } : choice

const choiceOfType = (type: FieldType): OutputType | null => {
  if (typeof type === "string") {
    return (OUTPUT_TYPES as ReadonlyArray<string>).includes(type) ? (type as OutputType) : null
  }
  return "list" in type && type.list === "string" ? "list" : null
}

/**
 * The card the form stands for: `none`, `fields`, `text`. A view (a presenter's template, from a
 * file) is edited as its fields: nothing offers views on the web.
 */
const choiceOf = (form: OutputForm | undefined): "none" | "fields" | "text" =>
  form === undefined ? "none" : form.form === "view" ? "fields" : form.form

/** A name for a new field, not taken yet: `field`, `field_2`… */
const freeName = (outputs: ReadonlyArray<OutputSpec>): string => {
  const taken = new Set(outputs.map((one) => one.name))
  for (let index = 1; ; index += 1) {
    const name = index === 1 ? "field" : `field_${index}`
    if (!taken.has(name)) return name
  }
}

export interface OutputEditorProps {
  readonly form: OutputForm | undefined
  readonly outputs: ReadonlyArray<OutputSpec>
  /** The action's issues about its output (`output`, `outputs.<i>.<field>`). */
  readonly issues?: ReadonlyArray<Issue> | undefined
  readonly onChange: (form: OutputForm | undefined, outputs: ReadonlyArray<OutputSpec>) => void
}

/**
 * The output of an action, as every action editor edits it: none, fields, or a text. A form that
 * names a view keeps it, and its fields are edited as fields; the core checks them at save.
 */
export const OutputEditor = ({ form, outputs, issues = [], onChange }: OutputEditorProps) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const selected = choiceOf(form)

  const choose = (choice: string) => {
    if (choice === selected) return
    if (choice === "none") return onChange(undefined, [])
    if (choice === "fields") {
      return onChange(
        { form: "fields" },
        outputs.filter((one) => one.name !== TEXT_OUTPUT),
      )
    }
    const kept = outputs.find((one) => one.name === TEXT_OUTPUT)
    return onChange({ form: "text" }, [textOutputSpec(kept?.description)])
  }

  const options = [
    { value: "none", label: t("outputEditor.none"), description: t("outputEditor.noneHelp") },
    { value: "fields", label: t("outputEditor.fields"), description: t("outputEditor.fieldsHelp") },
    { value: "text", label: t("outputEditor.text"), description: t("outputEditor.textHelp") },
  ]
  const formIssues = issues.filter((issue) => issue.at === "output")

  return (
    <div className="flex flex-col gap-4" data-testid="output-editor">
      <RadioGroup
        aria-label={t("outputEditor.title")}
        variant="cards"
        columns={3}
        value={selected}
        onChange={choose}
        options={options}
      />
      {form?.form === "view" ? (
        <Banner tone="waiting" icon={TriangleAlert}>
          {t("outputEditor.view")}
        </Banner>
      ) : null}
      {formIssues.map((issue, index) => (
        <Banner key={`${issue.code}-${index}`} tone="waiting" icon={TriangleAlert}>
          <TextView text={issueText(issue)} />
        </Banner>
      ))}
      {selected === "none" ? null : selected === "text" ? (
        <TextOutput outputs={outputs} onChange={(next) => onChange(form, next)} />
      ) : (
        <OutputRows
          outputs={outputs}
          issues={issues}
          onChange={(next) => onChange(form ?? { form: "fields" }, next)}
        />
      )}
      {selected === "none" || outputs.length === 0 || form === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <p className="text-caption text-secondary">{t("outputEditor.preview")}</p>
          <div className="rounded-lg border border-dashed border-default px-3 py-2">
            <OutputView
              drawn={{ form, specs: outputs, version: null }}
              outputs={sampleOutputsOf(outputs, (spec) => show(spec.label))}
            />
          </div>
        </div>
      )}
    </div>
  )
}

/** A text output: what Claude reads to write it. */
const TextOutput = ({
  outputs,
  onChange,
}: {
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly onChange: (outputs: ReadonlyArray<OutputSpec>) => void
}) => {
  const t = useT(SdkWebMessages)
  const spec = outputs.find((one) => one.name === TEXT_OUTPUT) ?? textOutputSpec()
  return (
    <Field label={t("outputEditor.textHint")}>
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          size="sm"
          value={spec.description}
          onChange={(event) => onChange([{ ...spec, description: event.target.value }])}
        />
      )}
    </Field>
  )
}

/**
 * The fields of an output, one per line: its name in mono, its label, its type, "Required", ×,
 * and under it what Claude reads.
 */
const OutputRows = ({
  outputs,
  issues,
  onChange,
}: {
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly issues: ReadonlyArray<Issue>
  readonly onChange: (outputs: ReadonlyArray<OutputSpec>) => void
}) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const issuesAt = (path: string) => issues.filter((issue) => issue.at === path)
  const replace = (index: number, spec: OutputSpec) =>
    onChange(outputs.map((one, at) => (at === index ? spec : one)))
  return (
    <div className="flex flex-col gap-2">
      {outputs.length === 0 ? null : (
        <ul className="divide-y divide-subtle rounded-lg border border-default">
          {outputs.map((spec, index) => {
            const at = `outputs.${index}`
            const rowIssues = [
              ...issuesAt(`${at}.name`),
              ...issuesAt(`${at}.label`),
              ...issuesAt(`${at}.description`),
              ...issuesAt(`${at}.type`),
            ]
            const choice = choiceOfType(spec.type)
            return (
              <li key={index} className="flex flex-col gap-1.5 px-3 py-2.5">
                <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_minmax(0,9rem)_auto_auto] items-center gap-2">
                  <Input
                    size="sm"
                    aria-label={t("outputEditor.fieldName")}
                    className="font-mono"
                    spellCheck={false}
                    autoComplete="off"
                    invalid={issuesAt(`${at}.name`).length > 0}
                    value={spec.name}
                    onChange={(event) => replace(index, { ...spec, name: event.target.value })}
                  />
                  <Input
                    size="sm"
                    aria-label={t("outputEditor.labelOf", { name: spec.name })}
                    placeholder={t("outputEditor.fieldLabel")}
                    value={"literal" in spec.label ? spec.label.literal : show(spec.label)}
                    onChange={(event) =>
                      replace(index, { ...spec, label: literal(event.target.value) })
                    }
                  />
                  <Select<OutputType | "other">
                    size="sm"
                    aria-label={t("outputEditor.typeOf", { name: spec.name })}
                    disabled={choice === null}
                    value={choice ?? "other"}
                    onChange={(next) => {
                      if (next !== "other") replace(index, { ...spec, type: typeOfChoice(next) })
                    }}
                    options={[
                      ...OUTPUT_TYPES.map((one) => ({
                        value: one,
                        label: t(`outputEditor.type.${one}`),
                      })),
                      ...(choice === null
                        ? [{ value: "other" as const, label: t("outputEditor.type.other") }]
                        : []),
                    ]}
                  />
                  <Switch
                    checked={isRequired(spec)}
                    label={
                      <span className="text-small text-secondary">
                        {t("outputEditor.required")}
                      </span>
                    }
                    onChange={(required) => replace(index, { ...spec, required })}
                  />
                  <IconButton
                    icon={X}
                    size="sm"
                    label={t("outputEditor.remove", { name: spec.name })}
                    onClick={() => onChange(outputs.filter((_, at) => at !== index))}
                  />
                </div>
                <Input
                  size="sm"
                  aria-label={t("outputEditor.descriptionOf", { name: spec.name })}
                  placeholder={t("outputEditor.fieldDescription")}
                  value={spec.description}
                  onChange={(event) => replace(index, { ...spec, description: event.target.value })}
                />
                {rowIssues.map((issue, at) => (
                  <p key={`${issue.code}-${at}`} className="text-small text-danger">
                    <TextView text={issueText(issue)} />
                  </p>
                ))}
              </li>
            )
          })}
        </ul>
      )}
      <Button
        variant="secondary"
        size="sm"
        icon={Plus}
        className="w-fit"
        onClick={() =>
          onChange([
            ...outputs,
            {
              name: freeName(outputs),
              type: "string",
              label: literal(""),
              description: "",
            },
          ])
        }
      >
        {t("outputEditor.addField")}
      </Button>
    </div>
  )
}
