import type { Issue } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { SpecsEditor, useStillFilled } from "@daive/sdk/web"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { type Readers, refText } from "../../shared/refs.ts"
import {
  type FormOf,
  fieldReaders,
  fieldRef,
  fieldsOf,
  reservedIn,
  setFields,
} from "../model/fields.ts"
import { useStepTitle } from "./canvasNodes.ts"

/** A change of the workflow; those of a same `group`, close in time, are one step of undo. */
export type Change = (
  next: (now: WorkflowDocument) => WorkflowDocument,
  group?: string | null,
) => void

/** What still reads a value, before it goes: `“Fix it”, the output report read it…`. */
export const useStillRead = (): ((readers: Readers) => string | null) => {
  const t = useT(WorkflowsMessages)
  const titleIn = useStepTitle()
  return ({ steps, outputs }) => {
    const count = steps.length + outputs.length
    if (count === 0) return null
    const what = [
      ...steps.map((step) => `“${titleIn(step)}”`),
      ...outputs.map((name) => t("fields.output", { name })),
    ].join(", ")
    return t("fields.stillRead", { count, what })
  }
}

/** Where the fields of `form` are kept while their JSON does not read (`SpecsEditor`). */
export const fieldsPlace = (bench: string, form: FormOf): string =>
  `${bench}:${form === null ? "inputs" : `${form}:fields`}`

/** The fields I am asked: a workflow's inputs, the form of a question. */
export const FieldsEditor = ({
  bench,
  document,
  form,
  issues,
  at,
  onChange,
}: {
  /** The draft they are in. */
  readonly bench: string
  readonly document: WorkflowDocument
  readonly form: FormOf
  readonly issues: ReadonlyArray<Issue>
  /** Where they are in the document: `inputs`, `steps.1.fields`. */
  readonly at: string
  readonly onChange: Change
}) => {
  const stillRead = useStillRead()
  const stillFilled = useStillFilled(form === null ? document.bindings : undefined)
  const said = (name: string) =>
    [stillRead(fieldReaders(document, form, name)), stillFilled(name)]
      .filter((one) => one !== null)
      .join(" ")
  return (
    <SpecsEditor
      kind="inputs"
      place={fieldsPlace(bench, form)}
      specs={fieldsOf(document, form)}
      issues={issues}
      at={at}
      reserved={reservedIn(form)}
      refOf={(path) => refText(fieldRef(form, path.join(".")))}
      stillRead={(name) => said(name) || null}
      onChange={(fields, typing) =>
        onChange(
          (now) => setFields(now, form, fields),
          typing === null ? null : `field:${form ?? ""}:${typing}`,
        )
      }
    />
  )
}
