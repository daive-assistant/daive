import {
  type InputSpec,
  type Issue,
  issueText,
  literal,
  readJsonText,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, JsonField, SegmentedControl } from "@daive/sdk/ui"
import { FieldsInput, readValue } from "@daive/sdk/web"
import { TriangleAlert } from "lucide-react"
import { useState } from "react"
import { VariablesWebMessages } from "../messages.ts"
import { type Draft, isUnread, setText, setValue, textOfValue } from "../model/draft.ts"

/** The value of a variable, field by field as its type says, or as JSON: both edit the same one. */
export const ValueEditor = ({
  draft,
  onChange,
}: {
  readonly draft: Draft
  readonly onChange: (draft: Draft) => void
}) => {
  const t = useT(VariablesWebMessages)
  const [chosen, setChosen] = useState<"form" | "json">("form")
  const { type, value } = draft.document
  const unread = isUnread(draft)
  const mode = unread ? "json" : chosen
  const input: InputSpec = { name: "value", type, label: literal(t("editor.valueName")) }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex justify-end">
        <SegmentedControl
          aria-label={t("editor.mode")}
          size="sm"
          value={mode}
          onChange={(next) => {
            setChosen(next)
            // What I wrote is in the draft: it is laid out again when I come back to it.
            if (next === "form" && draft.text !== null) onChange(setValue(draft, value))
          }}
          options={[
            {
              value: "form",
              label: t("editor.mode.form"),
              ...(unread ? { disabled: true, hint: t("editor.modeUnread") } : {}),
            },
            { value: "json", label: t("editor.mode.json") },
          ]}
        />
      </div>
      {mode === "form" ? (
        <FieldsInput
          input={input}
          // Nothing given yet is not wrong yet: the save says it.
          value={value ?? undefined}
          onChange={(next: Value) => onChange(setValue(draft, next))}
        />
      ) : (
        <ValueByHand draft={draft} onChange={onChange} />
      )}
      {unread ? (
        <Banner
          tone="waiting"
          icon={TriangleAlert}
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange(setValue(draft, draft.document.value))}
            >
              {t("editor.drop")}
            </Button>
          }
        >
          {t("editor.unread")}
        </Banner>
      ) : null}
    </div>
  )
}

const ValueByHand = ({
  draft,
  onChange,
}: {
  readonly draft: Draft
  readonly onChange: (draft: Draft) => void
}) => {
  const t = useT(VariablesWebMessages)
  const text = textOfValue(draft)
  const read = readValue(text, draft.document.type)
  const words = (issue: Issue) => <TextView text={issueText(issue)} />
  return (
    <JsonField
      aria-label={t("editor.valueName")}
      value={text}
      onChange={(next) => onChange(setText(draft, next))}
      minLines={6}
      fine={t("editor.fine")}
      // A name written twice would be lost by laying it out.
      tidy={readJsonText(text)._tag !== "Twice"}
      problems={
        read._tag === "Problems"
          ? read.problems.map(({ line, issue }) => ({ line, at: issue.at, words: words(issue) }))
          : []
      }
    />
  )
}
