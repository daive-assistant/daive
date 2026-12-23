import type { SettingsField } from "@daive/sdk/contracts"
import type { FieldDescriptor } from "@daive/sdk/ui"

/**
 * A declared field as `SchemaFields` draws it, its fields in declared order and groups:
 * a `section` becomes its group, a `text` with `format: "url"` an url field.
 */
export const descriptorOf = (field: SettingsField): FieldDescriptor => {
  const base = {
    name: field.name,
    label: field.label,
    required: (field.type === "text" || field.type === "secret") && field.required === true,
    ...(field.help === undefined ? {} : { help: field.help }),
    ...(field.section === undefined ? {} : { group: field.section }),
  }
  switch (field.type) {
    case "text":
      return {
        ...base,
        kind: field.format === "url" ? "url" : "text",
        ...(field.placeholder === undefined ? {} : { placeholder: field.placeholder }),
        pattern: field.pattern,
      }
    case "secret":
      return { ...base, kind: "secret" }
    case "select":
      return { ...base, kind: "select", options: field.options }
    case "toggle":
      return { ...base, kind: "toggle" }
    case "number":
      return {
        ...base,
        kind: "number",
        min: field.min,
        max: field.max,
        step: field.step,
        ...(field.unit === undefined ? {} : { unit: field.unit }),
      }
    case "path":
      return { ...base, kind: "path", directory: field.directory }
    case "origins":
    case "list":
      return {
        ...base,
        kind: "list",
        item: "text",
        ...(field.placeholder === undefined ? {} : { placeholder: field.placeholder }),
      }
  }
}
