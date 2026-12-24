import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  effectiveBindings,
  type FieldType,
  type InputSpec,
  isFileType,
  isListType,
  isRequired,
  literal,
  modelSchemaOf,
  needsNoTarget,
  someType,
  TARGET_WORDS,
  type Text,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { modelNameOf, type ToolDocument } from "./tool.ts"

/** What of a script makes a tool's parameters. */
export type ToolScript = Pick<MyScript, "inputs" | "bindings" | "placement">

/** The kinds of target a script works on, a workspace aside: the session's own is taken for it. */
export const targetKindsOf = (
  script: Pick<ToolScript, "bindings" | "placement">,
): ReadonlyArray<string> => [
  ...new Set(
    effectiveBindings(script)
      .map((binding) => binding.kind)
      .filter((kind) => kind !== WORKSPACE_KIND),
  ),
]

/**
 * The parameter that names what a script works on: `target`, `works_on` when an input of the
 * script has that name already; `null` for a script that works on a workspace alone, or on nothing.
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
    // Without one, a script that works on a workspace too takes the session's, and one that works
    // in none runs on nothing.
    ...(needsNoTarget(script) ||
    effectiveBindings(script).some((binding) => binding.kind === WORKSPACE_KIND)
      ? { required: false }
      : {}),
  }
}

/** The inputs the target fills by itself, whichever it is: Claude may leave them out. */
const filledByTarget = (script: ToolScript, name: string): boolean => {
  // One that may run on no target at all has nothing to take them from.
  if (needsNoTarget(script)) return false
  const bindings = effectiveBindings(script)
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
    if (holdsFile(input.type) && !(isRequired(input) && input.default === undefined)) return []
    const own = Object.hasOwn(words, input.name) ? (words[input.name] ?? "").trim() : ""
    const filled = input.name !== target && filledByTarget(script, input.name)
    const said = own === "" ? fallbackOf(input) : own
    const help = filled ? `${said} Taken from the target when left out.` : said
    return [{ ...input, help: literal(help), ...(filled ? { required: false } : {}) }]
  })
}

/** Whether a value of `type` holds a file, which Claude has no way to give. */
export const holdsFile = (type: FieldType): boolean => someType(type, isFileType)

/** Whether the model must give `input`. */
export const mustGive = (input: InputSpec): boolean =>
  isRequired(input) && (input.default ?? null) === null

// --- What the model reads -----------------------------------------------------------------------
// The core derives a made tool's JSON Schema from its inputs. A page cannot ask it for a tool that
// is not saved yet, so the same words are put here on the same types (`modelSchemaOf`);
// `test/plugin.team.test.ts` holds it to the schema a session is really given.

/** What the model reads of a parameter: its words, the words of its choices, its default. */
export const describedParameter = (input: InputSpec): string => {
  const choices = Object.entries(input.choiceLabels ?? {})
    .map(([value, label]) => `${value}: ${literalOf(label)}`)
    .join("; ")
  const scalar = isListType(input.type) ? input.type.list : input.type
  return [
    literalOf(input.help ?? input.label),
    ...(typeof scalar === "object" && "target" in scalar ? [TARGET_WORDS] : []),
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
        const field = modelSchemaOf(input.type).annotate({ description: describedParameter(input) })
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
