/**
 * My actions as subagents of a session (spec 26): the core knows none of them by name, and Claude
 * Code learns of them through one door. The core reads only `ActionKind.subagent`, the bindings and
 * `SessionSpec.listens`; `packages/` names no agent a plugin or an example writes, nor one a
 * subscription offers, but for the syntax `@agent-` of Claude Code, which is allowed by name. The
 * option `agents` of Claude Code is built by `agentsOf` alone (`sdkTranslation.ts`), from
 * `request.subagents`, and read back (`supportedAgents`) by the real adapter; the scripted one
 * plays both.
 *
 * Read from the sources' text: it keeps a mistake out, not a plugin written to get around it.
 */

import { codeOf, escapeRegExp, type Source, stringLiteralsOf } from "./scan.ts"

/** The syntax of Claude Code that names a subagent in a message: the core may write it. */
export const AGENT_SYNTAX = "@agent-"

/**
 * Whether a string literal names the agent `name`: as an action (`agent:<name>`), as Claude Code's
 * mention (`@agent-<name>`), or as it is when it is no plain word (`fix-the-pipeline`, not
 * `review`, which the core writes for what it says).
 */
export const namesAgent = (value: string, name: string): boolean => {
  const it = escapeRegExp(name)
  return (
    (name.includes("-") && value === name) ||
    value === `agent:${name}` ||
    new RegExp(`${escapeRegExp(AGENT_SYNTAX)}${it}(?![a-z0-9-])`).test(value)
  )
}

/**
 * The names of the agents the sources of the plugins and the examples write: the `name` of an
 * agent's document (`version: DOCUMENT_VERSION`), the `id` of a template (the name an agent made
 * from it takes) and the agent a subscription offers (`offer`).
 */
export const agentNamesOf = (sources: ReadonlyArray<Source>): ReadonlyArray<string> => {
  const names = new Set<string>()
  for (const source of sources) {
    const patterns = [
      /version:\s*DOCUMENT_VERSION,\s*name:\s*["']([a-z0-9-]+)["']/g,
      /\boffer:\s*["']([a-z0-9-]+)["']/g,
      ...(/\/templates\.ts$/.test(source.path) ? [/\bid:\s*["']([a-z0-9-]+)["']/g] : []),
    ]
    for (const pattern of patterns) {
      for (const found of source.text.matchAll(pattern)) {
        if (found[1] !== undefined) names.add(found[1])
      }
    }
  }
  return [...names].toSorted()
}

/** An exception: the file may hold the literal (a word that is also an agent's name). */
export interface AllowedAgentName {
  readonly path: string
  readonly literal: string
  readonly reason: string
}

export interface AgentNameViolation {
  readonly path: string
  readonly line: number
  readonly literal: string
  readonly agent: string
}

/** The literals of `sources` that name one of `names`, minus the allowed ones. */
export const agentNameViolations = (
  sources: ReadonlyArray<Source>,
  names: ReadonlyArray<string>,
  allowed: ReadonlyArray<AllowedAgentName>,
): ReadonlyArray<AgentNameViolation> =>
  sources.flatMap((source) =>
    stringLiteralsOf(source.text).flatMap((literal) => {
      const agent = names.find((name) => namesAgent(literal.value, name))
      const excused = allowed.some(
        (entry) => entry.path === source.path && entry.literal === literal.value,
      )
      return agent === undefined || excused
        ? []
        : [{ path: source.path, line: literal.line, literal: literal.value, agent }]
    }),
  )

/** The files that build Claude Code's option `agents`, or read back what it holds. */
export const AGENTS_DOORS: ReadonlyArray<string> = [
  "packages/core/src/server/sessions/adapters/sdkTranslation.ts",
  "packages/core/src/server/sessions/adapters/ClaudeCodeSdk.ts",
  "packages/core/src/server/sessions/adapters/scripted/ScriptedClaudeCode.ts",
]

/** What a property `agents:` is followed by when it declares a type, not a value. */
const TYPE_AFTER = /^\s*(?:Readonly)?(?:Array|Record|ReadonlyArray|Set|Map)<|^\s*Effect\.Effect</

/**
 * The lines of `text` that give an object the property `agents` (an option of Claude Code) or call
 * `supportedAgents`: a member declared `readonly agents:`, or a parameter typed `agents: Array<…>`,
 * gives nothing.
 */
export const agentsDoorsIn = (text: string): ReadonlyArray<string> =>
  codeOf(text)
    .split("\n")
    .flatMap((line, index) => {
      const found: Array<string> = []
      for (const match of line.matchAll(/(readonly\s+)?\bagents\??\s*:/g)) {
        const after = line.slice((match.index ?? 0) + match[0].length)
        if (match[1] === undefined && !TYPE_AFTER.test(after)) found.push("agents:")
      }
      if (/\bsupportedAgents\b/.test(line)) found.push("supportedAgents")
      return found.map((what) => `${index + 1}: ${what}`)
    })

/** Whether `agentsOf` builds the option from `request.subagents`, and nothing else. */
export const agentsOfReadsSubagents = (text: string): boolean => {
  const code = codeOf(text)
  const start = code.indexOf("const agentsOf = (request: ConversationRequest) =>")
  if (start < 0) return false
  const end = code.indexOf("\n}\n", start)
  const body = code.slice(start, end < 0 ? undefined : end)
  return /request\.subagents\b/.test(body) && (body.match(/\bagents:/g) ?? []).length === 1
}
