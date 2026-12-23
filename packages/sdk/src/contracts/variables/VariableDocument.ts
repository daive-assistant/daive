import { Schema } from "effect"
import { referencesIn, schemaOf } from "../launch/namedSchemas.ts"
import { FieldType, isFileType, isListType, isRecordType, someType } from "../values/FieldType.ts"
import { canonicalJson } from "../values/fingerprint.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { Value, valueIssues } from "../values/Value.ts"
import { VariablesMessages } from "./messages.ts"

/** A variable, as its file holds it (`<project>/variables/<name>.json`, in git). */
export const VariableDocument = Schema.Struct({
  version: Schema.Literal(1),
  /** Its key and file name, and what a script imports: letters, digits and `_`. */
  name: Schema.String,
  /** One sentence of what it is for; may be empty. */
  description: Schema.String,
  /** A plain type, a named schema it refers to, or one of its own. */
  type: FieldType,
  value: Value,
})
export type VariableDocument = typeof VariableDocument.Type

/** What the name of a variable may be: a script imports it as it is. */
export const VARIABLE_NAME = /^[a-z][A-Za-z0-9_]{0,39}$/

/** The most a value takes, as JSON: 64 KiB. */
export const VARIABLE_BYTES = 65_536

/** The words of JavaScript nothing can be named by in a module. */
export const JAVASCRIPT_WORDS: ReadonlySet<string> = new Set([
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
])

const encodeType = Schema.encodeSync(FieldType)

/** `type` with each schema it refers to by its name alone, whatever shape that schema has now. */
const byName = (type: FieldType): Value => {
  const name = schemaOf(type)
  if (name !== null) return { schema: name }
  if (isListType(type)) return { list: byName(type.list) }
  if (!isRecordType(type)) return encodeType(type) as Value
  return {
    record: Object.fromEntries(
      Object.entries(type.record).map(([field, one]) => [field, byName(one)]),
    ),
  }
}

/**
 * What an approval of a variable is of: its type and its value, whatever the layout of its file. A
 * schema its type refers to is there by its name: that it changes is no change of the variable.
 */
export const variableContent = ({
  type,
  value,
}: Pick<VariableDocument, "type" | "value">): string =>
  canonicalJson({
    type: referencesIn(type).length === 0 ? (encodeType(type) as Value) : byName(type),
    value,
  })

/**
 * What is wrong with a variable by itself, each problem at its field (`name`, `type`,
 * `value.0.login`). Pure: the editor shows them as I type, the server refuses a save that has any.
 */
export const variableIssues = (document: VariableDocument): ReadonlyArray<Issue> => {
  const { name, type, value } = document
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => found.push(issueOf(text, at))
  if (name === "") add(VariablesMessages.text("issue.nameEmpty"), "name")
  else if (!VARIABLE_NAME.test(name)) add(VariablesMessages.text("issue.nameInvalid"), "name")
  else if (JAVASCRIPT_WORDS.has(name)) {
    add(VariablesMessages.text("issue.nameReserved", { name }), "name")
  }
  if (someType(type, isFileType)) add(VariablesMessages.text("issue.file"), "type")
  if (someType(type, (one) => typeof one === "object" && "target" in one)) {
    add(VariablesMessages.text("issue.target"), "type")
  }
  if (someType(type, (one) => isRecordType(one) && Object.keys(one.record).length === 0)) {
    add(VariablesMessages.text("issue.noField"), "type")
  }
  if (value === null) add(VariablesMessages.text("issue.valueEmpty"), "value")
  else if (JSON.stringify(value).length > VARIABLE_BYTES) {
    add(VariablesMessages.text("issue.valueTooLarge", { max: VARIABLE_BYTES }), "value")
  } else {
    for (const issue of valueIssues(type, value)) {
      found.push({ ...issue, at: issue.at === undefined ? "value" : `value.${issue.at}` })
    }
  }
  return found
}
