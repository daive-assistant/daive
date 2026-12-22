import { type CatalogSnapshot, isListType, isRecordType } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { Plus } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { knownAtEnd, knownRef, loneRef, type Readers } from "../../shared/refs.ts"
import { addOutput, outputsOf, removeOutput, setOutput, typeKeyOf } from "../model/fields.ts"
import { FieldRow, NameField, ROWS } from "./FieldRows.tsx"
import type { Change } from "./FieldsEditor.tsx"
import { TextWithValues } from "./GivenField.tsx"

/** Nothing in a workflow reads its own outputs. */
const NOBODY: Readers = { steps: [], outputs: [] }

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
  /** The type of what is read, in words; a text around references is a text. */
  const typeOf = (given: string): string => {
    if (given.trim() === "") return ""
    const lone = loneRef(given)
    const read = lone === null ? { type: "text" as const } : knownRef(known, lone)
    if (read === null) return ""
    const key = typeKeyOf(read.type)
    if (key !== null) return t(`fields.type.${key}`)
    if (isListType(read.type)) return t("fields.type.items")
    return t(isRecordType(read.type) ? "fields.type.record" : "fields.type.target")
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className={ROWS}>
        {outputs.map(([name, given], index) => (
          <FieldRow
            key={index}
            name={name}
            label={given}
            type={typeOf(given)}
            open={open === index}
            onToggle={() => setOpen((now) => (now === index ? null : index))}
            invalid={given.trim() === ""}
            readers={NOBODY}
            onRemove={() => {
              setOpen(null)
              onChange((now) => removeOutput(now, index))
              add.current?.querySelector("button")?.focus()
            }}
          >
            <NameField
              name={name}
              others={outputs.flatMap(([one], at) => (at === index ? [] : [one]))}
              form="outputs"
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
