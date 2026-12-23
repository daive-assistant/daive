import { Braces, List, ListChecks } from "lucide-react"
import {
  type FieldType,
  fieldsIn,
  isRecordType,
  issueOf,
  schemaOf,
  TYPE_LIMITS,
} from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { SegmentedControl } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { SchemaByHand } from "./SchemaByHand.tsx"
import { printType, readType, typeKeyOf, typeOfKey } from "./specs.ts"
import { EditedSchema, TypeDetails } from "./TypeFields.tsx"

const SHAPES = [
  { shape: "record", icon: Braces },
  { shape: "list", icon: List },
  { shape: "choice", icon: ListChecks },
] as const

export interface SchemaEditorProps {
  /** The type of a named schema: an object, a list or a choice. */
  readonly type: FieldType
  /** `typing` names the text being typed; `null` for a change of its own. */
  readonly onChange: (type: FieldType, typing: string | null) => void
  /** Where a JSON Schema that does not read yet is kept (`useUnreadProblem([place])`). */
  readonly place: string
  /** What it is called, for the names of its parts. */
  readonly name: string
  /** Its whole name in the catalog, so that it is not offered in itself; `null` for a new one. */
  readonly schema: string | null
  /** It stays an object (the data of an event): no other shape is offered, nor read by hand. */
  readonly fieldsOnly?: boolean | undefined
}

/** The fields whose words differ between two printed types; empty when they are not both objects. */
const fieldsChanged = (from: string, to: string): string => {
  const read = (text: string) => {
    const said = readType(text)
    return said._tag === "Type" && isRecordType(said.type) ? said.type.record : null
  }
  const [before, now] = [read(from), read(to)]
  if (before === null || now === null) return ""
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((name) => JSON.stringify(before[name]) !== JSON.stringify(now[name]))
    .join(", ")
}

/**
 * One named schema, edited as fields or as its JSON Schema: the rows and the rules of `SpecsEditor`,
 * for the type of a schema instead of a list of inputs or outputs.
 */
export const SchemaEditor = ({
  type,
  onChange,
  place,
  name,
  schema,
  fieldsOnly = false,
}: SchemaEditorProps) => {
  const t = useT(SdkWebMessages)
  const printed = printType(type)
  const key = typeKeyOf(type)
  const shape = key === "list" || key === "choice" ? key : "record"
  return (
    <SchemaByHand
      place={place}
      testId="schema-editor"
      said={printed}
      printed={printed}
      refusal={null}
      read={(text) => {
        const read = readType(text)
        if (read._tag === "Problems") return read
        return fieldsOnly && !isRecordType(read.type)
          ? {
              _tag: "Problems",
              problems: [{ line: 1, issue: issueOf(SdkWebMessages.text("schemas.fieldsOnly")) }],
              twice: false,
            }
          : {
              _tag: "Read",
              said: printType(read.type),
              lost: () => [],
              take: () => onChange(read.type, null),
            }
      }}
      changed={fieldsChanged}
      label={t("schemas.jsonLabel")}
      help={t("schemas.jsonHelp")}
    >
      <EditedSchema value={schema}>
        <div className="flex min-w-0 flex-col gap-4">
          {schemaOf(type) === null && !fieldsOnly ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              <SegmentedControl
                aria-label={t("schemas.shape")}
                value={shape}
                onChange={(next) => {
                  if (next === shape) return
                  // An object made a list of itself, and back, keeps its fields.
                  if (next === "list" && isRecordType(type)) return onChange({ list: type }, null)
                  if (next === "record" && typeof type === "object" && "list" in type) {
                    if (isRecordType(type.list)) return onChange(type.list, null)
                  }
                  onChange(typeOfKey(next, [t("specs.first"), t("specs.second")]), null)
                }}
                options={SHAPES.map(({ shape, icon }) => ({
                  value: shape,
                  icon,
                  label: t(`schemas.shape.${shape}`),
                }))}
              />
              <span className="text-small text-secondary">{t(`schemas.shape.${shape}Help`)}</span>
            </div>
          ) : null}
          <TypeDetails
            type={type}
            name={name}
            path={[]}
            depth={0}
            room={TYPE_LIMITS.fields - fieldsIn(type)}
            onChange={onChange}
            none={fieldsOnly ? t("schemas.noFieldsOnly") : undefined}
          />
        </div>
      </EditedSchema>
    </SchemaByHand>
  )
}
