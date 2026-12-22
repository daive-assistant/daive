import { type Issue, issueOf } from "@daive/sdk/contracts"
import { SkillsMessages } from "../messages.ts"
import type { Invocation, SkillFields, SkillPlace } from "./skill.ts"

/**
 * What Claude Code does with a skill's fields, the pure part both sides read: its invocation, the
 * names it refuses, the problems of a skill, the rules of its `allowed-tools`.
 */

/** The longest a new skill's name may be (the open standard). */
export const NAME_MAX = 64

/** The open standard's names: lower case, digits and single hyphens. Stricter than Claude Code's. */
export const STANDARD_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Names Claude Code keeps for itself, in any case: the sync folder, Anthropic's own skills. */
const RESERVED = /^(?:synced|anthropic-skills)$/i

/** Whether `name` may be a new skill's folder: the open standard's rule, minus the reserved names. */
export const isNewSkillName = (name: string): boolean =>
  name.length >= 1 && name.length <= NAME_MAX && STANDARD_NAME.test(name) && !RESERVED.test(name)

/**
 * Characters Claude Code refuses in a name: control, zero-width, private-use, unassigned and
 * direction characters, `<` and `>`.
 */
const REFUSED_CHARACTER =
  /[\p{Cc}\p{Co}\p{Cn}\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u061c<>]/u

/** Whether Claude Code loads a skill named `name`: no refused character, no blank but single spaces between words. */
export const isAcceptedName = (name: string): boolean =>
  name !== "" &&
  !REFUSED_CHARACTER.test(name) &&
  name === name.trim() &&
  !/\s{2,}|[^\S ]/.test(name)

/** Whether `name` is kept by Claude Code outside a plugin: `anthropic-skills`, `anthropic-skills:*`. */
export const isAnthropicName = (name: string): boolean =>
  name.toLowerCase() === "anthropic-skills" || name.toLowerCase().startsWith("anthropic-skills:")

/** The four states, from the two fields. */
export const invocationOf = (
  fields: Pick<SkillFields, "disableModelInvocation" | "userInvocable">,
): Invocation => {
  const manual = fields.disableModelInvocation === true
  const user = fields.userInvocable !== false
  return manual ? (user ? "manual" : "inactive") : user ? "auto" : "claudeOnly"
}

/** The two fields a state writes. */
export const invocationFields = (
  invocation: Invocation,
): { readonly disableModelInvocation: boolean; readonly userInvocable: boolean } => ({
  disableModelInvocation: invocation === "manual" || invocation === "inactive",
  userInvocable: invocation === "auto" || invocation === "manual",
})

/** Whether a person may run it by typing `/name`. */
export const isUserInvocable = (invocation: Invocation): boolean =>
  invocation === "auto" || invocation === "manual"

/**
 * The rules of `allowed-tools` written as one string, `Read, Grep` or `Bash(git add *) Read`:
 * split at the commas and blanks outside parentheses.
 */
export const splitRules = (text: string): ReadonlyArray<string> => {
  const found: Array<string> = []
  let depth = 0
  let current = ""
  for (const char of text) {
    if (depth === 0 && (char === "," || /\s/.test(char))) {
      if (current !== "") found.push(current)
      current = ""
      continue
    }
    if (char === "(") depth++
    if (char === ")") depth = Math.max(0, depth - 1)
    current += char
  }
  if (current !== "") found.push(current)
  return found
}

/** The words of a list written as one string: blanks and commas between them. */
export const splitWords = (text: string): ReadonlyArray<string> =>
  text.split(/[\s,]+/).filter((word) => word !== "")

/** A shell command the body runs before Claude reads it: `` !`…` `` or a line of a ```` ```! ```` block. */
export interface InjectedCommand {
  readonly command: string
  /** As written: `` !`git status` `` or the block. */
  readonly written: string
}

/** The commands of `body` that run before Claude sees the skill. */
export const injectedCommands = (body: string): ReadonlyArray<InjectedCommand> => {
  const found: Array<InjectedCommand> = []
  const blocks = /^```!\s*\n([\s\S]*?)^```\s*$/gm
  for (const match of body.matchAll(blocks)) {
    const text = (match[1] ?? "").trim()
    if (text !== "") found.push({ command: text, written: match[0].trim() })
  }
  const outside = body.replace(blocks, "")
  for (const match of outside.matchAll(/(?:^|(?<=\s))!`([^`\n]+)`/gm)) {
    const command = (match[1] ?? "").trim()
    if (command !== "") found.push({ command, written: match[0].trim() })
  }
  return found
}

/** Whether a rule of `allowed-tools` lets `command` run in `tool` (`Bash`, `PowerShell`). */
export const ruleAllows = (rule: string, tool: string, command: string): boolean => {
  if (rule === tool) return true
  const match = new RegExp(`^${tool}\\(([\\s\\S]*)\\)$`).exec(rule.trim())
  if (match === null) return false
  const content = (match[1] ?? "").trim()
  // `git add:*`, the older spelling, is `git add *`.
  const pattern = content.endsWith(":*") ? `${content.slice(0, -2)} *` : content
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s\\S]*")
  // `git diff *` also allows `git diff` alone.
  const any = " [\\s\\S]*"
  const loose = source.endsWith(any) ? `${source.slice(0, -any.length)}(?: [\\s\\S]*)?` : source
  return new RegExp(`^${loose}$`).test(command.trim())
}

/** Whether `allowed-tools` lets every line of `command` run without a question. */
export const commandAllowed = (
  rules: ReadonlyArray<string>,
  shell: string | null,
  command: string,
): boolean => {
  const tool = shell === "powershell" ? "PowerShell" : "Bash"
  return command
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .every((line) => rules.some((rule) => ruleAllows(rule, tool, line)))
}

/** Whether a rule lets a shell run: `Bash`, `Bash(…)`, `PowerShell(…)`. */
export const isShellRule = (rule: string): boolean =>
  /^(?:Bash|PowerShell)(?:\(|$)/.test(rule.trim())

/** `$name` placeholders of `body` other than `$ARGUMENTS`, `$N`, `${…}` and `\$`. */
export const namedPlaceholders = (body: string): ReadonlyArray<string> => {
  const names = new Set<string>()
  for (const match of body.matchAll(/(?<!\\)\$([A-Za-z_][A-Za-z0-9_-]*)/g)) {
    const name = match[1] ?? ""
    if (name !== "ARGUMENTS") names.add(name)
  }
  return [...names]
}

/** Claude Code cuts `description` and `when_to_use` together past this in its listing. */
export const LISTING_MAX = 1536
/** The open standard's longest description. */
export const DESCRIPTION_MAX = 1024
/** The open standard's longest `compatibility`. */
export const COMPATIBILITY_MAX = 500
/** Claude Code's advice: a `SKILL.md` under 500 lines. */
export const BODY_LINES_MAX = 500

/** The codes of the problems that keep Claude Code from loading a skill or reading its fields. */
export const BLOCKING_CODES: ReadonlyArray<string> = [
  "skills.issue.nameMissing",
  "skills.issue.nameRefused",
  "skills.issue.reserved",
  "skills.issue.invalidYaml",
  "skills.issue.invalidSchema",
]

export const isBlocking = (issue: Issue): boolean => BLOCKING_CODES.includes(issue.code)

/** What the problems of a skill are read from. */
export interface SkillFacts {
  readonly place: SkillPlace
  /** Its folder's own name (`notes` for `synced/notes`). */
  readonly folderName: string
  readonly synced: boolean
  readonly fields: SkillFields
  readonly body: string
}

/**
 * The problems of a skill whose frontmatter was read: a name Claude Code refuses or
 * keeps, then the warnings. The file's own problems (YAML, schema, a link) are the reader's.
 */
export const skillIssues = ({ place, folderName, synced, fields, body }: SkillFacts) => {
  const issues: Array<Issue> = []
  const name = fields.name ?? folderName
  if (name === "") {
    issues.push(issueOf(SkillsMessages.text("issue.nameMissing"), "name"))
  } else if (!isAcceptedName(name)) {
    issues.push(issueOf(SkillsMessages.text("issue.nameRefused"), "name"))
  }
  if (place._tag !== "Plugin" && isAnthropicName(name)) {
    issues.push(issueOf(SkillsMessages.text("issue.reserved", { name }), "name"))
  } else if (place._tag === "Workspace" && /^synced$/i.test(folderName)) {
    issues.push(issueOf(SkillsMessages.text("issue.reserved", { name: folderName }), "name"))
  }
  if (fields.name !== null && fields.name !== folderName && !synced) {
    issues.push(
      issueOf(
        SkillsMessages.text("issue.nameMismatch", { name: fields.name, folder: folderName }),
        "name",
      ),
    )
  }
  if (fields.description === null || fields.description.trim() === "") {
    issues.push(issueOf(SkillsMessages.text("issue.noDescription"), "description"))
  }
  for (const [field, value] of [
    ["description", fields.description],
    ["whenToUse", fields.whenToUse],
  ] as const) {
    if (value !== null && /[<>]/.test(value)) {
      issues.push(issueOf(SkillsMessages.text("issue.angleBrackets"), field))
    }
  }
  const listed = (fields.description ?? "").length + (fields.whenToUse ?? "").length
  if (listed > LISTING_MAX) {
    issues.push(
      issueOf(
        SkillsMessages.text("issue.listingTooLong", { count: listed, max: LISTING_MAX }),
        "description",
      ),
    )
  }
  const lines = body.split("\n").length
  if (lines > BODY_LINES_MAX) {
    issues.push(issueOf(SkillsMessages.text("issue.bodyTooLong", { count: lines }), "body"))
  }
  if (fields.context !== "fork") {
    if (fields.agent !== null) {
      issues.push(issueOf(SkillsMessages.text("issue.forkOnly", { field: "agent" }), "agent"))
    }
    if (fields.background !== null) {
      issues.push(
        issueOf(SkillsMessages.text("issue.forkOnly", { field: "background" }), "background"),
      )
    }
  }
  const declared = fields.arguments ?? []
  if (declared.length > 0) {
    for (const placeholder of namedPlaceholders(body)) {
      // An all-caps word is a shell variable (`$HOME`), not an argument.
      if (!declared.includes(placeholder) && placeholder !== placeholder.toUpperCase()) {
        issues.push(issueOf(SkillsMessages.text("issue.undeclared", { name: placeholder }), "body"))
      }
    }
  }
  const rules = fields.allowedTools ?? []
  for (const injected of injectedCommands(body)) {
    if (!commandAllowed(rules, fields.shell, injected.command)) {
      issues.push(
        issueOf(
          SkillsMessages.text("issue.commandNotAllowed", { command: injected.command }),
          "body",
        ),
      )
    }
  }
  return issues
}
