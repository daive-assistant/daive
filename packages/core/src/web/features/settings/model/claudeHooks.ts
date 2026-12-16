import type { ClaudeSettingsDocument } from "@daive/sdk/contracts"
import { isObject, type Json } from "./claudeCatalog.ts"

/**
 * Settings > Claude: the `hooks` of Claude Code's `settings.json`, by event, then by
 * matcher, then the commands, prompts, agents, HTTP calls and MCP tools each runs; and the patch a
 * hook added, changed or removed makes. Pure. A hook's keys the form does not know are kept.
 */

/** Claude Code's events, as `HOOK_EVENTS` of the Agent SDK has them, the usual ones first. */
export const HOOK_EVENTS = [
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PostToolBatch",
  "PermissionRequest",
  "PermissionDenied",
  "UserPromptSubmit",
  "UserPromptExpansion",
  "Notification",
  "Stop",
  "StopFailure",
  "SubagentStart",
  "SubagentStop",
  "SessionStart",
  "SessionEnd",
  "Setup",
  "PreCompact",
  "PostCompact",
  "PreModelSwitch",
  "PostModelSwitch",
  "TeammateIdle",
  "TaskCreated",
  "TaskCompleted",
  "Elicitation",
  "ElicitationResult",
  "ConfigChange",
  "WorktreeCreate",
  "WorktreeRemove",
  "InstructionsLoaded",
  "CwdChanged",
  "FileChanged",
  "DirectoryAdded",
  "MessageDisplay",
  "PreSkillShellCommand",
] as const
export type HookEvent = (typeof HOOK_EVENTS)[number]

export const isHookEvent = (value: string): value is HookEvent =>
  (HOOK_EVENTS as ReadonlyArray<string>).includes(value)

/** The events whose matcher is a tool's name (`Bash`, `Edit|Write`, `mcp__.*`). */
export const TOOL_EVENTS: ReadonlyArray<string> = [
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "PermissionDenied",
]

export const HOOK_TYPES = ["command", "prompt", "agent", "http", "mcp_tool"] as const
export type HookType = (typeof HOOK_TYPES)[number]

export const isHookType = (value: string): value is HookType =>
  (HOOK_TYPES as ReadonlyArray<string>).includes(value)

/** Where a hook is: its event, its matcher group, its place in the group. */
export interface HookAt {
  readonly event: string
  readonly group: number
  readonly index: number
}

export interface HookEntry {
  readonly at: HookAt
  /** `null`: every tool, every source. */
  readonly matcher: string | null
  readonly type: string
  readonly hook: Readonly<Record<string, Json>>
}

export interface EventHooks {
  readonly event: string
  readonly hooks: ReadonlyArray<HookEntry>
}

const arrayOf = (value: Json | undefined): ReadonlyArray<Json> =>
  Array.isArray(value) ? value : []

const matcherOf = (value: Json | undefined): string | null =>
  typeof value === "string" && value !== "" && value !== "*" ? value : null

/** The hooks of the file by event, the events as Claude Code lists them, unknown ones after. */
export const hooksOf = (document: ClaudeSettingsDocument): ReadonlyArray<EventHooks> => {
  const hooks = isObject(document.hooks) ? document.hooks : {}
  const rank = (event: string) => {
    const at = (HOOK_EVENTS as ReadonlyArray<string>).indexOf(event)
    return at === -1 ? HOOK_EVENTS.length : at
  }
  return Object.keys(hooks)
    .toSorted((a, b) => rank(a) - rank(b))
    .map((event) => ({
      event,
      hooks: arrayOf(hooks[event]).flatMap((group, groupAt) =>
        isObject(group)
          ? arrayOf(group.hooks).flatMap((hook, index) =>
              isObject(hook)
                ? [
                    {
                      at: { event, group: groupAt, index },
                      matcher: matcherOf(group.matcher),
                      type: typeof hook.type === "string" ? hook.type : "command",
                      hook,
                    },
                  ]
                : [],
            )
          : [],
      ),
    }))
    .filter((one) => one.hooks.length > 0)
}

export const hookCount = (document: ClaudeSettingsDocument): number =>
  hooksOf(document).reduce((sum, one) => sum + one.hooks.length, 0)

/** What a hook runs, in one line: its command, its prompt, its URL or its MCP tool. */
export const hookSummary = (hook: Readonly<Record<string, Json>>): string => {
  const text = (key: string) => (typeof hook[key] === "string" ? (hook[key] as string) : "")
  switch (hook.type) {
    case "prompt":
    case "agent":
      return text("prompt")
    case "http":
      return text("url")
    case "mcp_tool":
      return `${text("server")} › ${text("tool")}`
    default: {
      const args = Array.isArray(hook.args)
        ? hook.args.filter((one) => typeof one === "string")
        : []
      return [text("command"), ...args].join(" ")
    }
  }
}

/** A hook as the form edits it. */
export interface HookDraft {
  readonly event: string
  readonly matcher: string
  readonly type: HookType
  /** The command, the prompt, or the URL, as the type says. */
  readonly body: string
  readonly server: string
  readonly tool: string
  readonly model: string
  /** Seconds, as typed. */
  readonly timeout: string
  readonly condition: string
  readonly statusMessage: string
  readonly async: boolean
  readonly once: boolean
}

export const emptyDraft = (event: string = "PreToolUse"): HookDraft => ({
  event,
  matcher: "",
  type: "command",
  body: "",
  server: "",
  tool: "",
  model: "",
  timeout: "",
  condition: "",
  statusMessage: "",
  async: false,
  once: false,
})

const BODY_KEY: Readonly<Record<HookType, string | null>> = {
  command: "command",
  prompt: "prompt",
  agent: "prompt",
  http: "url",
  mcp_tool: null,
}

export const draftOf = (entry: HookEntry): HookDraft => {
  const hook = entry.hook
  const text = (key: string) => (typeof hook[key] === "string" ? (hook[key] as string) : "")
  const type = isHookType(entry.type) ? entry.type : "command"
  const bodyKey = BODY_KEY[type]
  return {
    event: entry.at.event,
    matcher: entry.matcher ?? "",
    type,
    body: bodyKey === null ? "" : text(bodyKey),
    server: text("server"),
    tool: text("tool"),
    model: text("model"),
    timeout: typeof hook.timeout === "number" ? String(hook.timeout) : "",
    condition: text("if"),
    statusMessage: text("statusMessage"),
    async: hook.async === true,
    once: hook.once === true,
  }
}

/** What is missing or wrong in a draft. */
export type DraftProblem = "body" | "server" | "timeout" | "matcher"

export const draftProblemOf = (draft: HookDraft): DraftProblem | null => {
  if (draft.type === "mcp_tool") {
    if (draft.server.trim() === "" || draft.tool.trim() === "") return "server"
  } else if (draft.body.trim() === "") return "body"
  if (draft.timeout.trim() !== "" && !/^[1-9]\d*$/.test(draft.timeout.trim())) return "timeout"
  if (draft.matcher.trim() !== "") {
    try {
      new RegExp(draft.matcher.trim())
    } catch {
      return "matcher"
    }
  }
  return null
}

/** The keys the form writes; a hook's other keys (`args`, `headers`…) stay as they were. */
const FORM_KEYS = [
  "type",
  "command",
  "prompt",
  "url",
  "server",
  "tool",
  "model",
  "timeout",
  "if",
  "statusMessage",
  "async",
  "once",
]

/** The hook a draft writes, over `original`'s keys when the type did not change. */
export const hookOfDraft = (
  draft: HookDraft,
  original?: Readonly<Record<string, Json>>,
): Record<string, Json> => {
  const kept: Record<string, Json> =
    original !== undefined && original.type === draft.type
      ? Object.fromEntries(Object.entries(original).filter(([key]) => !FORM_KEYS.includes(key)))
      : {}
  const hook: Record<string, Json> = { type: draft.type }
  const bodyKey = BODY_KEY[draft.type]
  if (bodyKey !== null) hook[bodyKey] = draft.body.trim()
  if (draft.type === "mcp_tool") {
    hook.server = draft.server.trim()
    hook.tool = draft.tool.trim()
  }
  if ((draft.type === "prompt" || draft.type === "agent") && draft.model.trim() !== "")
    hook.model = draft.model.trim()
  if (draft.timeout.trim() !== "") hook.timeout = Number(draft.timeout.trim())
  if (draft.condition.trim() !== "") hook.if = draft.condition.trim()
  if (draft.statusMessage.trim() !== "") hook.statusMessage = draft.statusMessage.trim()
  if (draft.type === "command" && draft.async) hook.async = true
  if (draft.once) hook.once = true
  return { ...hook, ...kept }
}

/** A change of the hooks. */
export type HookChange =
  | { readonly _tag: "add"; readonly draft: HookDraft }
  | { readonly _tag: "update"; readonly at: HookAt; readonly draft: HookDraft }
  | { readonly _tag: "remove"; readonly at: HookAt }

type Groups = Array<Record<string, Json>>

const groupsAt = (hooks: Readonly<Record<string, Json>>, event: string): Groups =>
  arrayOf(hooks[event]).flatMap((group) =>
    isObject(group) ? [{ ...group, hooks: [...arrayOf(group.hooks)] }] : [],
  )

const removeAt = (
  hooks: Record<string, Json>,
  at: HookAt,
): Readonly<Record<string, Json>> | null => {
  const groups = groupsAt(hooks, at.event)
  const group = groups[at.group]
  if (group === undefined) return null
  const list = arrayOf(group.hooks)
  const removed = list[at.index]
  if (!isObject(removed)) return null
  groups[at.group] = { ...group, hooks: list.filter((_, index) => index !== at.index) }
  const kept = groups.filter((one) => arrayOf(one.hooks).length > 0)
  if (kept.length === 0) delete hooks[at.event]
  else hooks[at.event] = kept
  return removed
}

const add = (hooks: Record<string, Json>, draft: HookDraft, hook: Record<string, Json>) => {
  const event = draft.event
  const matcher = draft.matcher.trim()
  const groups = groupsAt(hooks, event)
  const same = groups.findIndex((group) => (matcherOf(group.matcher) ?? "") === matcher)
  if (same === -1) {
    groups.push(matcher === "" ? { hooks: [hook] } : { matcher, hooks: [hook] })
  } else {
    const group = groups[same] as Record<string, Json>
    groups[same] = { ...group, hooks: [...arrayOf(group.hooks), hook] }
  }
  hooks[event] = groups
}

/** The patch of `hooks` a change makes; an empty `hooks` goes. */
export const hooksPatch = (
  document: ClaudeSettingsDocument,
  change: HookChange,
): ClaudeSettingsDocument => {
  const hooks: Record<string, Json> = isObject(document.hooks) ? { ...document.hooks } : {}
  if (change._tag === "add") {
    add(hooks, change.draft, hookOfDraft(change.draft))
  } else if (change._tag === "remove") {
    removeAt(hooks, change.at)
  } else {
    const groups = groupsAt(hooks, change.at.event)
    const group = groups[change.at.group]
    const original = group === undefined ? undefined : arrayOf(group.hooks)[change.at.index]
    const before = isObject(original) ? original : undefined
    const sameGroup =
      group !== undefined &&
      change.draft.event === change.at.event &&
      (matcherOf(group.matcher) ?? "") === change.draft.matcher.trim()
    const hook = hookOfDraft(change.draft, before)
    if (sameGroup && before !== undefined) {
      const list = [...arrayOf(group.hooks)]
      list[change.at.index] = hook
      groups[change.at.group] = { ...group, hooks: list }
      hooks[change.at.event] = groups
    } else {
      removeAt(hooks, change.at)
      add(hooks, change.draft, hook)
    }
  }
  return { hooks: Object.keys(hooks).length === 0 ? null : hooks }
}
