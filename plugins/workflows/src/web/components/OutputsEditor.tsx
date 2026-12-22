import type { CatalogSnapshot } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { FIELD_ROWS, FieldRow, NameField, useTypeWords } from "@daive/sdk/web"
import { Plus } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { knownAtEnd, knownRef, loneRef } from "../../shared/refs.ts"
import { addOutput, outputsOf, removeOutput, setOutput } from "../model/fields.ts"
import type { Change } from "./FieldsEditor.tsx"
import { TextWithValues } from "./GivenField.tsx"

/** What the workflow gives once over: a name, and the value it reads; its type is that value's. */
export const OutputsEditor = ({
  document,
  catalog,
  onChange,
}: {
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  readonly onChange: Change
}) => {
  const t = useT(WorkflowsMessages)
  const [open, setOpen] = useState<number | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const add = useRef<HTMLSpanElement | null>(null)
  const known = useMemo(() => knownAtEnd(document, catalog), [document, catalog])
  const outputs = outputsOf(document)
  const typeWords = useTypeWords()
  /** The type of what is read, in words; a text around references is a text. */
  const typeOf = (given: string): string => {
    if (given.trim() === "") return ""
    const lone = loneRef(given)
    if (lone === null) return typeWords("text")
    const read = knownRef(known, lone)
    return read === null ? "" : typeWords(read.type)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className={FIELD_ROWS}>
        {outputs.map(([name, given], index) => (
          <FieldRow
            key={index}
            name={name}
            label={given}
            type={typeOf(given)}
            open={open === index}
            onToggle={() => setOpen((now) => (now === index ? null : index))}
            invalid={given.trim() === ""}
            onRemove={() => {
              setOpen(null)
              onChange((now) => removeOutput(now, index))
              add.current?.querySelector("button")?.focus()
            }}
          >
            <NameField
              name={name}
              others={outputs.flatMap(([one], at) => (at === index ? [] : [one]))}
              focused={added === index}
              onRename={(to) => onChange((now) => setOutput(now, index, [to, given]))}
            />
            <TextWithValues
              label={t("fields.reads")}
              value={given}
              known={known}
              onChange={(value) =>
                onChange((now) => setOutput(now, index, [name, value]), `output:${index}`)
              }
            />
          </FieldRow>
        ))}
      </ul>
      <span ref={add}>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={() => {
            onChange((now) => addOutput(now, "output"))
            setOpen(outputs.length)
            setAdded(outputs.length)
          }}
        >
          {t("fields.addOutput")}
        </Button>
      </span>
    </div>
  )
}
