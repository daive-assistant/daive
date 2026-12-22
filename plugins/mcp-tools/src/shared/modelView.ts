import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  effectiveBindings,
  type FieldType,
  type InputSpec,
  isListType,
  isRecordType,
  isRequired,
  isRequiredField,
  literal,
  type RecordType,
  type ScalarType,
  type Text,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { modelNameOf, type ToolDocument } from "./tool.ts"

/** What of a script makes a tool's parameters. */
export type ToolScript = Pick<MyScript, "inputs" | "bindings">

/** The kinds of target a script works on, a workspace aside: the session's own is taken for it. */
export const targetKindsOf = (script: Pick<ToolScript, "bindings">): ReadonlyArray<string> => [
  ...new Set(
    effectiveBindings(script.bindings)
      .map((binding) => binding.kind)
      .filter((kind) => kind !== WORKSPACE_KIND),
  ),
]

/**
 * The parameter that names what a script works on: `target`, `works_on` when an input of the
 * script has that name already; `null` for a script that works on a workspace alone.
 */
export const targetParameterOf = (script: ToolScript): string | null => {
  if (targetKindsOf(script).length === 0) return null
  const names = new Set(script.inputs.map((input) => input.name))
  return ["target", "works_on", "tool_target"].find((name) => !names.has(name)) ?? "tool_target"
}

const literalOf = (text: Text | undefined): string =>
  text === undefined ? "" : "literal" in text ? text.literal : text.key

/** What the model reads of an input when the tool says nothing of its own: its help, else its label. */
export const fallbackOf = (input: InputSpec): string =>
  literalOf(input.help).trim() || literalOf(input.label)

/** The input `target` of a tool whose script works on `kinds`. */
const targetInput = (name: string, script: ToolScript): InputSpec => {
  const kinds = targetKindsOf(script)
  const [only] = kinds
  const one = kinds.length === 1 && only !== undefined && only !== "*"
  const named = kinds.filter((kind) => kind !== "*").join(" or ")
  const what = named === "" ? "What it works on." : `What it works on: ${named}.`
  return {
    name,
    type: one ? { target: only } : "string",
    label: literal("Target"),
    help: literal(one ? what : `${what} A reference or a URL.`),
    // Without one, a script that works on a workspace too takes the session's.
    ...(effectiveBindings(script.bindings).some((binding) => binding.kind === WORKSPACE_KIND)
      ? { required: false }
      : {}),
  }
}

/** The inputs the target fills by itself, whichever it is: Claude may leave them out. */
const filledByTarget = (script: ToolScript, name: string): boolean => {
  const bindings = effectiveBindings(script.bindings)
  return bindings.every((binding) => Object.hasOwn(binding.inputs ?? {}, name))
}

/**
 * The parameters of a tool, as inputs the core gives the model (`MadeTool.inputs`): the target its
 * script works on, then the script's inputs in their order and with their types, each with the
 * tool's words when it has some. An input the target fills may be left out; an optional file is not
 * among them, since Claude cannot give one. Pure.
 */
export const parametersOf = (
  script: ToolScript,
  words: Readonly<Record<string, string>> = {},
): ReadonlyArray<InputSpec> => {
  const target = targetParameterOf(script)
  const all = [...(target === null ? [] : [targetInput(target, script)]), ...script.inputs]
  return all.flatMap((input): ReadonlyArray<InputSpec> => {
    if (input.type === "file" && !(isRequired(input) && input.default === undefined)) return []
    const own = Object.hasOwn(words, input.name) ? (words[input.name] ?? "").trim() : ""
    const filled = input.name !== target && filledByTarget(script, input.name)
    const said = own === "" ? fallbackOf(input) : own
    const help = filled ? `${said} Taken from the target when left out.` : said
    return [{ ...input, help: literal(help), ...(filled ? { required: false } : {}) }]
  })
}

/** Whether the model must give `input`. */
export const mustGive = (input: InputSpec): boolean =>
  isRequired(input) && (input.default ?? null) === null

// --- What the model reads -----------------------------------------------------------------------
// The core derives a made tool's JSON Schema from its inputs. A page cannot ask it for a tool that
// is not saved yet, so the same rule is written here; `test/plugin.test.ts` holds it to the schema a
// session is really given.

const scalarSchema = (type: ScalarType): Schema.Top => {
  if (typeof type === "object") {
    return "choice" in type ? Schema.Literals(type.choice) : Schema.String
  }
  return type === "number" ? Schema.Number : type === "boolean" ? Schema.Boolean : Schema.String
}

const recordSchema = (type: RecordType): Schema.Top =>
  Schema.Struct(
    Object.fromEntries(
      Object.entries(type.record).map(([name, field]) => {
        const schema = fieldSchema(field)
        return [name, isRequiredField(type, name) ? schema : Schema.optionalKey(schema)]
      }),
    ),
  )

const fieldSchema = (type: FieldType): Schema.Top => {
  if (isRecordType(type)) return recordSchema(type)
  if (!isListType(type)) return scalarSchema(type)
  const item = type.list
  return Schema.Array(isRecordType(item) ? recordSchema(item) : scalarSchema(item))
}

/** What the model reads of a parameter: its words, the words of its choices, its default. */
export const describedParameter = (input: InputSpec): string => {
  const choices = Object.entries(input.choiceLabels ?? {})
    .map(([value, label]) => `${value}: ${literalOf(label)}`)
    .join("; ")
  const scalar = isListType(input.type) ? input.type.list : input.type
  return [
    literalOf(input.help ?? input.label),
    ...(typeof scalar === "object" && "target" in scalar ? ["A reference or a URL."] : []),
    ...(choices === "" ? [] : [`Choices: ${choices}.`]),
    ...((input.default ?? null) === null ? [] : [`Default: ${JSON.stringify(input.default)}.`]),
  ]
    .filter((sentence) => sentence.trim() !== "")
    .join(" ")
}

/** A tool as Claude Code receives it. */
export interface ModelView {
  readonly name: string
  readonly description: string
  readonly input_schema: Readonly<Record<string, unknown>>
}

/** What Claude Code is given of the tool `name`. Pure. */
export const modelViewOf = (
  name: string,
  document: Pick<ToolDocument, "description">,
  parameters: ReadonlyArray<InputSpec>,
): ModelView => {
  const schema = Schema.Struct(
    Object.fromEntries(
      parameters.map((input) => {
        const field = fieldSchema(input.type).annotate({ description: describedParameter(input) })
        return [input.name, mustGive(input) ? field : Schema.optionalKey(field)]
      }),
    ),
  )
  return {
    name: modelNameOf(name),
    description: document.description,
    input_schema: Schema.toJsonSchemaDocument(schema).schema as Record<string, unknown>,
  }
}
