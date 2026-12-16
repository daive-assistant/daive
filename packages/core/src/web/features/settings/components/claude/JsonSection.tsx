import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { CodeField, FormActionBar } from "@daive/sdk/ui"
import { useMemo, useState } from "react"
import { documentText, editedDocumentOf } from "../../model/claudeSettings.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { type Saved, useClaudeSave, useDraft } from "./useClaudeSave.ts"

const sameText = (a: string, b: string) => a === b

/** The whole file but its hidden values, as JSON, saved with its bar. */
export const JsonSection = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const save = useClaudeSave(saved)
  const savedText = useMemo(() => documentText(saved.document), [saved.document])
  const [text, setText] = useDraft(savedText, sameText)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const edited = useMemo(() => editedDocumentOf(text), [text])
  const dirty = text !== savedText
  const problem =
    edited._tag === "NotObject"
      ? t("jsonNotObject")
      : edited._tag === "NotJson"
        ? edited.line === null
          ? t("jsonInvalid")
          : t("jsonInvalidAt", { line: edited.line })
        : undefined
  const submit = async () => {
    if (edited._tag !== "Document") return
    setPending(true)
    const failed = await save({ _tag: "Replace", document: edited.document })
    setPending(false)
    setFailure(failed)
    // Saved: the text becomes the document as the file now shows it.
    if (failed === null) setText(documentText(edited.document))
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <CodeField
        aria-label={t("jsonLabel")}
        language="json"
        filename="settings.json"
        value={text}
        onChange={setText}
        minLines={24}
        problemLine={edited._tag === "NotJson" ? (edited.line ?? undefined) : undefined}
      />
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setText(savedText)
          setFailure(null)
        }}
        disabledReason={problem}
        error={failure === null ? undefined : <TextView text={failure} />}
      />
    </form>
  )
}
