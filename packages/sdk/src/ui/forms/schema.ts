import { keyOfWords, type TextOrNode } from "../internal/text.tsx"

/**
 * Plain descriptors of fields, so that a form can be drawn from a declaration: a
 * plugin's settings, an action's inputs. The SDK turns the contracts' schemas into these; the
 * components know no contract.
 */
export interface FieldBase {
  readonly name: string
  readonly label: TextOrNode
  /** One sentence under the field. */
  readonly help?: TextOrNode
  readonly required: boolean
  /** Fields with the same group are drawn together, under it, in the order groups first appear. */
  readonly group?: TextOrNode
  /** Folded under "Advanced" at the end of its group. */
  readonly advanced?: boolean | undefined
  /** Daive reads its value: a spinner; or the read failed, and the person types it. */
  readonly state?: "idle" | "reading" | "failed" | undefined
  /** Where its value comes from: "team/api!42 · failed_jobs". */
  readonly source?: TextOrNode
  /** Whose words its value holds: a team's or an outsider's are quoted as untrusted. */
  readonly trust?: "own" | "team" | "outside" | undefined
  /**
   * Its identifier (an input's `name`), shown in mono beside the label, v0's launch look: the
   * label line then also says the source after an arrow, and "optional" instead of a required
   * mark. `""`: that label line, without an identifier.
   */
  readonly code?: string | undefined
  /** Required and still empty: an amber ring, nothing is wrong yet (not red). */
  readonly missing?: boolean | undefined
}

export type FieldDescriptor =
  | (FieldBase & {
      readonly kind: "text" | "url" | "branch"
      readonly placeholder?: TextOrNode
      readonly pattern?: string | undefined
    })
  | (FieldBase & { readonly kind: "multiline" | "markdown"; readonly rows?: number | undefined })
  | (FieldBase & {
      readonly kind: "number"
      readonly min?: number | undefined
      readonly max?: number | undefined
      readonly step?: number | undefined
      readonly unit?: TextOrNode
    })
  | (FieldBase & { readonly kind: "toggle" })
  | (FieldBase & {
      readonly kind: "select"
      readonly options: ReadonlyArray<{ readonly value: string; readonly label: TextOrNode }>
    })
  | (FieldBase & {
      readonly kind: "list"
      readonly item: "text" | "branch"
      readonly placeholder?: TextOrNode
    })
  | (FieldBase & { readonly kind: "path"; readonly directory: boolean })
  | (FieldBase & { readonly kind: "secret" })
  | (FieldBase & {
      readonly kind: "pick"
      readonly options: ReadonlyArray<{
        readonly value: string
        readonly label: TextOrNode
        readonly meta?: TextOrNode
      }>
      readonly many: boolean
    })

/** The control a descriptor is drawn with. */
export type ControlKind =
  | "input"
  | "textarea"
  | "number"
  | "switch"
  | "select"
  | "chips"
  | "path"
  | "secret"
  | "checklist"
  | "radio"

export const controlOf = (field: FieldDescriptor): ControlKind => {
  switch (field.kind) {
    case "text":
    case "url":
    case "branch":
      return "input"
    case "multiline":
    case "markdown":
      return "textarea"
    case "number":
      return "number"
    case "toggle":
      return "switch"
    case "select":
      return "select"
    case "list":
      return "chips"
    case "path":
      return "path"
    case "secret":
      return "secret"
    case "pick":
      return field.many ? "checklist" : "radio"
  }
}

/** A group of fields as drawn: its plain fields, then its advanced ones folded. */
export interface FieldGroup {
  readonly key: string
  /** Undefined for the fields of no group, drawn first without a title. */
  readonly title: TextOrNode | undefined
  readonly fields: ReadonlyArray<FieldDescriptor>
  readonly advanced: ReadonlyArray<FieldDescriptor>
}

/** The fields of no group first, then each group in the order it first appears. */
export const groupFields = (fields: ReadonlyArray<FieldDescriptor>): ReadonlyArray<FieldGroup> => {
  const order: Array<string> = []
  const groups = new Map<
    string,
    {
      title: TextOrNode | undefined
      fields: Array<FieldDescriptor>
      advanced: Array<FieldDescriptor>
    }
  >()
  const NONE = "\u0000none"
  for (const field of fields) {
    const key = field.group === undefined ? NONE : keyOfWords(field.group)
    let group = groups.get(key)
    if (group === undefined) {
      group = { title: field.group, fields: [], advanced: [] }
      groups.set(key, group)
      if (key === NONE) order.unshift(key)
      else order.push(key)
    }
    if (field.advanced === true) group.advanced.push(field)
    else group.fields.push(field)
  }
  return order.flatMap((key) => {
    const group = groups.get(key)
    return group === undefined ? [] : [{ key, ...group }]
  })
}

/**
 * The value a control shows for what the form holds: a missing or mistyped value becomes the
 * control's empty value, so that a form never crashes on a stale draft.
 */
export const shownValue = (field: FieldDescriptor, raw: unknown): unknown => {
  switch (controlOf(field)) {
    case "switch":
      return raw === true
    case "number":
      return typeof raw === "number" && Number.isFinite(raw)
        ? String(raw)
        : typeof raw === "string"
          ? raw
          : ""
    case "chips":
    case "checklist":
      return Array.isArray(raw) ? raw.filter((item) => typeof item === "string") : []
    case "select":
    case "radio":
      return typeof raw === "string" ? raw : null
    case "secret":
      return null
    default:
      return typeof raw === "string" ? raw : raw === undefined || raw === null ? "" : String(raw)
  }
}

/** What a number field's text gives the form: a number, or null while empty or not a number. */
export const numberOf = (text: string): number | null => {
  const trimmed = text.trim().replace(",", ".")
  if (trimmed === "") return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}
