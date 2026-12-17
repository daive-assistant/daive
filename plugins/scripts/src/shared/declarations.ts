import {
  type FieldType,
  type InputSpec,
  isRequired,
  isTextKey,
  type RecordType,
  type ScalarType,
} from "@daive/sdk/contracts"

/**
 * The declaration of a script's inputs as TypeScript: the global type `Input` its default export
 * receives, written by the server in `.types/<name>.input.d.ts` for VS Code and typed live by the
 * web editor from the inputs being written. Pure.
 */

/** The first line of the files Daive writes for the editors. */
export const EDITOR_FILE_HEADER =
  "// Written by Daive for the editors: it writes this file again, so do not edit it."

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

const keyOf = (name: string): string => (IDENTIFIER.test(name) ? name : JSON.stringify(name))

/** A doc comment's text, closed safely. */
const commentOf = (text: string): string => text.replaceAll("*/", "*\\/").replaceAll("\n", " ")

const scalarTypeOf = (type: ScalarType): string => {
  if (typeof type === "string") {
    switch (type) {
      case "number":
        return "number"
      case "boolean":
        return "boolean"
      case "file":
        return "{ readonly name: string; readonly mediaType: string; readonly base64: string }"
      default:
        return "string"
    }
  }
  if ("choice" in type) return type.choice.map((one) => JSON.stringify(one)).join(" | ")
  return "{ readonly kind: string; readonly id: string; readonly label: string }"
}

const recordTypeOf = (type: RecordType): string => {
  const fields = Object.entries(type.record).map(([name, field]) => {
    const required = type.required?.includes(name) ?? false
    const value =
      typeof field === "object" && "list" in field
        ? `ReadonlyArray<${scalarTypeOf(field.list)}>`
        : scalarTypeOf(field)
    return `readonly ${keyOf(name)}${required ? "" : "?"}: ${required ? value : `${value} | null`}`
  })
  return fields.length === 0 ? "Readonly<Record<string, unknown>>" : `{ ${fields.join("; ")} }`
}

/** The TypeScript type of a value of `type`, as a script receives it. */
export const tsTypeOf = (type: FieldType): string => {
  if (typeof type === "object" && "list" in type) {
    const item = type.list
    return `ReadonlyArray<${typeof item === "object" && "record" in item ? recordTypeOf(item) : scalarTypeOf(item)}>`
  }
  if (typeof type === "object" && "record" in type) return recordTypeOf(type)
  return scalarTypeOf(type)
}

/**
 * The fields of `inputs` as a TypeScript object type: optional when the input is not required and
 * has no default, with its label (and its help) as its doc comment. `indent` starts each field's
 * line.
 */
export const inputsTypeOf = (inputs: ReadonlyArray<InputSpec>, indent = "  "): string => {
  const fields = inputs.map((input) => {
    const label = isTextKey(input.label) ? input.label.key : input.label.literal
    const help =
      input.help === undefined ? "" : isTextKey(input.help) ? input.help.key : input.help.literal
    const optional = !isRequired(input) && input.default === undefined
    const doc = commentOf(help === "" ? label : `${label}: ${help}`)
    return `${indent}/** ${doc} */\n${indent}readonly ${keyOf(input.name)}${optional ? "?" : ""}: ${tsTypeOf(input.type)}`
  })
  return `{\n${fields.join("\n")}${fields.length === 0 ? "" : "\n"}${indent.slice(2)}}`
}

/** `.types/<name>.input.d.ts`: the global type `Input`, one field per input of `script.json`. */
export const inputDeclarationsOf = (inputs: ReadonlyArray<InputSpec>): string =>
  `${EDITOR_FILE_HEADER}

/** What the script receives as its first argument: its inputs, as script.json declares them. */
type Input = ${inputsTypeOf(inputs)}
`
