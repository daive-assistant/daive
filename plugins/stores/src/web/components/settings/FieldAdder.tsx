import type { RecordType } from "@daive/sdk/contracts"
import { Combobox } from "@daive/sdk/ui"
import { fieldAt, type Shapes } from "../../../shared/paths.ts"

/** A search among fields, those of an object or of a relation included: the one picked is added. */
export const FieldAdder = ({
  type,
  shapes,
  paths,
  label,
  onAdd,
}: {
  readonly type: RecordType
  readonly shapes: Shapes
  readonly paths: ReadonlyArray<string>
  readonly label: string
  readonly onAdd: (path: string) => void
}) =>
  paths.length === 0 ? null : (
    <Combobox
      size="sm"
      aria-label={label}
      placeholder={label}
      options={paths.map((path) => ({
        value: path,
        label: fieldAt(type, path, shapes)?.label ?? path,
        keywords: [path],
      }))}
      value={null}
      onChange={(path) => {
        if (path !== null) onAdd(path)
      }}
    />
  )
