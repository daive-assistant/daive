import { TriangleAlert } from "lucide-react"
import {
  type Issue,
  issueText,
  type OutputForm,
  type OutputSpec,
  TEXT_OUTPUT,
  textOutputSpec,
} from "../contracts/index.ts"
import { TextView, useT, useText } from "../i18n/react.tsx"
import { Banner, Field, Input, RadioGroup } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { OutputView } from "./OutputView.tsx"
import { sampleOutputsOf } from "./output.ts"
import { SpecsEditor } from "./SpecsEditor.tsx"
import { useUnreadSchema } from "./unread.ts"

/**
 * The card the form stands for: `none`, `fields`, `text`. A view (a presenter's template, from a
 * file) is edited as its fields: nothing offers views on the web.
 */
const choiceOf = (form: OutputForm | undefined): "none" | "fields" | "text" =>
  form === undefined ? "none" : form.form === "view" ? "fields" : form.form

export interface OutputEditorProps {
  readonly form: OutputForm | undefined
  readonly outputs: ReadonlyArray<OutputSpec>
  /** The action's issues about its output (`output`, `outputs.<i>.<field>`). */
  readonly issues?: ReadonlyArray<Issue> | undefined
  /** `typing` as `SpecsEditor` says it. */
  readonly onChange: (
    form: OutputForm | undefined,
    outputs: ReadonlyArray<OutputSpec>,
    typing: string | null,
  ) => void
  /** Where a JSON Schema of its fields that does not read yet is kept (`SpecsEditor`). */
  readonly place: string
}

/**
 * The output of an action, as every action editor edits it: none, fields, or a text. A form that
 * names a view keeps it, and its fields are edited as fields; the core checks them at save.
 */
export const OutputEditor = ({
  form,
  outputs,
  issues = [],
  onChange,
  place,
}: OutputEditorProps) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const selected = choiceOf(form)
  const [, setUnread] = useUnreadSchema(place)

  const choose = (choice: string) => {
    if (choice === selected) return
    // Its fields go, and with them the JSON that was to change them.
    setUnread(null)
    if (choice === "none") return onChange(undefined, [], null)
    if (choice === "fields") {
      return onChange(
        { form: "fields" },
        outputs.filter((one) => one.name !== TEXT_OUTPUT),
        null,
      )
    }
    const kept = outputs.find((one) => one.name === TEXT_OUTPUT)
    return onChange({ form: "text" }, [textOutputSpec(kept?.description)], null)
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
        <TextOutput outputs={outputs} onChange={(next) => onChange(form, next, "0.description")} />
      ) : (
        <SpecsEditor
          kind="outputs"
          place={place}
          specs={outputs}
          issues={issues}
          onChange={(next, typing) => onChange(form ?? { form: "fields" }, next, typing)}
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
