import { useT } from "@daive/sdk/i18n/react"
import { Button, CodeField } from "@daive/sdk/ui"
import { Braces } from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { parseDocument, printDocument, type WorkflowDocument } from "../../shared/document.ts"
import { InspectorPanel } from "./InspectorPanel.tsx"

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * The whole workflow as its file holds it, editable: Apply reads it and makes it one change, or
 * says that it cannot be read.
 */
export const JsonPanel = ({
  document,
  onApply,
  onClose,
}: {
  readonly document: WorkflowDocument
  readonly onApply: (next: WorkflowDocument) => void
  readonly onClose: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const shown = printDocument(document)
  const [text, setText] = useState(shown)
  const [problem, setProblem] = useState<"editor.jsonWrong" | "editor.jsonNotJson" | null>(null)
  const changed = text !== shown
  const apply = () => {
    const next = parseDocument(text)
    if (next === null) {
      setProblem(isJson(text) ? "editor.jsonWrong" : "editor.jsonNotJson")
      return
    }
    setProblem(null)
    onApply(next)
  }
  return (
    <InspectorPanel
      label={t("editor.json")}
      look={{ icon: Braces, tint: "sky" }}
      title={t("editor.json")}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            size="sm"
            disabled={!changed}
            onClick={() => {
              setText(shown)
              setProblem(null)
            }}
          >
            {t("editor.jsonReset")}
          </Button>
          <Button variant="primary" size="sm" disabled={!changed} onClick={apply}>
            {t("editor.jsonApply")}
          </Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <p className="text-small text-secondary">{t("editor.jsonHelp")}</p>
        <CodeField
          aria-label={t("editor.json")}
          language="json"
          value={text}
          onChange={(next) => {
            setText(next)
            setProblem(null)
          }}
          invalid={problem !== null}
          minLines={16}
        />
        {problem === null ? null : (
          <p role="alert" className="text-small text-danger">
            {t(problem)}
          </p>
        )}
      </div>
    </InspectorPanel>
  )
}
