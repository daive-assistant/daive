import { type AgentDocument, DOCUMENT_VERSION } from "@daive/plugin-agents/shared"
import { Effort, type InputSpec, type Text } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { SkillsMessages } from "../messages.ts"
import { isUserInvocable } from "./rules.ts"
import type { SkillSummary } from "./skill.ts"

/**
 * "Make it an agent", the pure part: the Agent document that runs a skill by its
 * command, and what the skill runs without asking. The agent is a copy: a later edit of the
 * skill does not change it.
 */

/** The input of a skill that takes its whole line (`$ARGUMENTS`, a hint without a group). */
export const ARGUMENTS_INPUT = "arguments"

/** One input the agent asks for, and the argument it fills as the skill wrote it. */
export interface SkillInput {
  readonly name: string
  readonly written: string
}

/** The groups of an `argument-hint` between `<>` or `[]`, the outermost alone. */
const hintGroups = (
  hint: string,
): ReadonlyArray<{ readonly text: string; readonly required: boolean }> => {
  const groups: Array<{ text: string; required: boolean }> = []
  let depth = 0
  let current = ""
  let required = false
  for (const char of hint) {
    if (char === "<" || char === "[") {
      if (depth > 0) current += char
      else required = char === "<"
      depth++
    } else if ((char === ">" || char === "]") && depth > 0) {
      depth--
      if (depth > 0) current += char
      else {
        groups.push({ text: current, required })
        current = ""
      }
    } else if (depth > 0) current += char
  }
  return groups
}

/** The alternatives of an `argument-hint`, split at each `|` outside `<>` and `[]`. */
const hintAlternatives = (hint: string): ReadonlyArray<string> => {
  const alternatives: Array<string> = []
  let depth = 0
  let current = ""
  for (const char of hint) {
    if (char === "<" || char === "[") depth++
    else if ((char === ">" || char === "]") && depth > 0) depth--
    if (char === "|" && depth === 0) {
      alternatives.push(current)
      current = ""
    } else current += char
  }
  return [...alternatives, current]
}

/** An issue's identifier given as an example, such as `AMP-1234`. */
const EXAMPLE_ISSUE_IDENTIFIER = /^[A-Z][A-Z0-9]*-\d+$/

/**
 * The words a group of a hint stands for, before an explanation (`any id` for
 * `any id: signer, …`); `null` for a flag such as `--dry-run`.
 */
const wordsOfHintGroup = (group: string): string | null => {
  const text = group.trim()
  if (text.startsWith("-")) return null
  if (EXAMPLE_ISSUE_IDENTIFIER.test(text)) return "identifier"
  const words = (text.split(/[,:;=|(]/)[0] ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "")
    .slice(0, 4)
  return words.length === 0 ? null : words.join(" ")
}

/**
 * An input name of the Agent (`InputName`: `^[a-z][a-z0-9_]{0,39}$`) for `written`: lower case,
 * each run of other characters one `_`, trimmed of `_`; `arg_` before a digit or `daive_`;
 * `arguments` when nothing is left; at most 40 characters.
 */
export const inputNameOf = (written: string): string => {
  let name = written
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
  if (name === "") return ARGUMENTS_INPUT
  if (/^[0-9]/.test(name) || name.startsWith("daive_")) name = `arg_${name}`
  return name.slice(0, 40).replace(/_+$/, "")
}

/** `names` made unique: a name seen before becomes `x_2`, `x_3`… (at most 40 characters). */
const unique = (inputs: ReadonlyArray<SkillInput>): ReadonlyArray<SkillInput> => {
  const taken = new Set<string>()
  return inputs.map((input) => {
    let name = input.name
    for (let index = 2; taken.has(name); index++) {
      const suffix = `_${index}`
      name = `${input.name.slice(0, 40 - suffix.length).replace(/_+$/, "")}${suffix}`
    }
    taken.add(name)
    return { ...input, name }
  })
}

/**
 * The inputs an `argument-hint` asks for: one per `<required>`
 * group, flags left out; else the first `[optional]` one; of alternatives split by `|`, the one
 * with the fewest; one `arguments` input for a hint without any group; none without a hint.
 */
export const inputsOfArgumentHint = (hint: string | null): ReadonlyArray<SkillInput> => {
  if (hint === null || hint.trim() === "") return []
  if (hintGroups(hint).length === 0) return [{ name: ARGUMENTS_INPUT, written: hint.trim() }]
  const candidates = hintAlternatives(hint).flatMap((alternative) => {
    const named = hintGroups(alternative).flatMap((group) => {
      const words = wordsOfHintGroup(group.text)
      return words === null
        ? []
        : [{ name: inputNameOf(words), written: group.text.trim(), required: group.required }]
    })
    const required = named.filter((group) => group.required)
    const chosen = required.length > 0 ? required : named.slice(0, 1)
    return chosen.length === 0 ? [] : [chosen.map(({ name, written }) => ({ name, written }))]
  })
  const fewest = candidates.reduce<ReadonlyArray<SkillInput> | undefined>(
    (best, one) => (best === undefined || one.length < best.length ? one : best),
    undefined,
  )
  return unique(fewest ?? [])
}

/** Whether a body runs a shell command as it loads: `` !`…` `` or a ```` ```! ```` block. */
const SHELL_INLINE = /!`([^`\n]+)`/g
const SHELL_BLOCK = /^```!\s*\n([\s\S]*?)^```/gm

/**
 * What a skill runs without asking while it is active, as written: each rule of its
 * `allowed-tools`, then each `` !`…` `` command and ```` ```! ```` block of its body.
 */
export const unaskedOf = (
  allowedTools: ReadonlyArray<string>,
  body: string,
): ReadonlyArray<string> => [
  ...allowedTools,
  ...[...body.matchAll(SHELL_INLINE)].map((match) => `!\`${match[1] ?? ""}\``),
  ...[...body.matchAll(SHELL_BLOCK)].map((match) => (match[1] ?? "").trim()),
]

/** Whether a skill may reach another system without a question: a shell rule or command. */
export const runsShell = (allowedTools: ReadonlyArray<string>, body: string): boolean =>
  allowedTools.some((rule) => /^(Bash|PowerShell)\b/.test(rule.trim())) ||
  /!`[^`\n]+`/.test(body) ||
  /^```!/m.test(body)

/**
 * The agent's name for `command`: lower case, each run of characters outside `[a-z0-9-]` one
 * `-`, trimmed of `-`, at most 64; `-2`, `-3`… after it when an agent has that name.
 */
export const agentNameOf = (command: string, taken: ReadonlySet<string>): string => {
  const base =
    command
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64)
      .replace(/-+$/, "") || "skill"
  if (!taken.has(base)) return base
  for (let index = 2; ; index++) {
    const suffix = `-${index}`
    const name = `${base.slice(0, 64 - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.has(name)) return name
  }
}

/**
 * Whether `command` can start an agent's first message as it is: one word, without the braces a
 * placeholder is written with.
 */
export const isAgentCommand = (command: string): boolean => /^[^\s{}]+$/.test(command)

/** Whether a skill can be made an agent: run with `/`, nothing blocking it, not hidden. */
export const canBeAgent = (
  skill: Pick<SkillSummary, "command" | "invocation" | "blocked" | "shadowedBy">,
): boolean =>
  isUserInvocable(skill.invocation) &&
  !skill.blocked &&
  skill.shadowedBy === null &&
  isAgentCommand(skill.command)

/** The help of an input whose value goes between double quotes. */
const QUOTED_HELP: Text = SkillsMessages.text("agent.quotedHelp")

const isEffort = Schema.is(Effort)

/** What `agentOfSkill` reads of a skill: its summary and its body. */
export interface SkillForAgent {
  readonly summary: Pick<
    SkillSummary,
    "command" | "description" | "arguments" | "argumentHint" | "model" | "effort" | "allowedTools"
  >
  readonly body: string
}

/**
 * The Agent document that runs `skill`: `/<command>` then one placeholder per input,
 * quoted when there are two or more; inputs from `arguments`, else the hint, else `$ARGUMENTS`;
 * the skill's model and effort; `external` effects when it runs a shell command unasked.
 */
export const agentOfSkill = (
  skill: SkillForAgent,
  takenNames: ReadonlySet<string>,
): AgentDocument => {
  const { summary, body } = skill
  const inputs: ReadonlyArray<SkillInput> =
    summary.arguments.length > 0
      ? unique(summary.arguments.map((written) => ({ name: inputNameOf(written), written })))
      : summary.argumentHint !== null && summary.argumentHint.trim() !== ""
        ? inputsOfArgumentHint(summary.argumentHint)
        : /\$ARGUMENTS\b/.test(body)
          ? [{ name: ARGUMENTS_INPUT, written: "$ARGUMENTS" }]
          : []
  const quoted = inputs.length >= 2
  const placeholders = inputs.map(({ name }) => (quoted ? `"{{ ${name} }}"` : `{{ ${name} }}`))
  const specs = inputs.map((input): InputSpec => {
    const whole = input.name === ARGUMENTS_INPUT
    return {
      name: input.name,
      type: whole ? "text" : "string",
      label: { literal: input.written },
      required: !whole,
      ...(whole ? { multiline: true } : {}),
      ...(quoted ? { help: QUOTED_HELP } : {}),
    }
  })
  const model = summary.model?.trim() ?? ""
  const effort = summary.effort?.trim() ?? ""
  return {
    version: DOCUMENT_VERSION,
    name: agentNameOf(summary.command, takenNames),
    label: `/${summary.command}`,
    description: summary.description ?? "",
    instructions: [`/${summary.command}`, ...placeholders].join(" "),
    ...(model !== "" && model !== "inherit" ? { model } : {}),
    ...(isEffort(effort) ? { effort } : {}),
    autonomy: "ask",
    inputs: specs,
    bindings: [],
    ...(runsShell(summary.allowedTools, body) ? { effects: "external" as const } : {}),
  }
}
