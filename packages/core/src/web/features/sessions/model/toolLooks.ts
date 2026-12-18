import {
  type CommandEnd,
  type OperationInfo,
  operationToolName,
  type RanCommand,
  ranCommandOf,
  type SessionToolInfo,
  type Text,
  type ToolResult,
} from "@daive/sdk/contracts"
import type { SessionsWebMessages } from "../messages.ts"

/** The verb of a call's line, a key of `web.sessions`. */
export type VerbKey = Extract<keyof (typeof SessionsWebMessages)["messages"]["en"], `verb${string}`>

/** The kinds of calls a card knows how to draw. */
export type ToolKind =
  | "shell"
  | "edit"
  | "write"
  | "read"
  | "search"
  | "web"
  | "todos"
  | "subagent"
  | "question"
  | "plan"
  | "skill"
  | "mcp"
  | "other"

/** A todo of a `TodoWrite` call. */
export interface Todo {
  readonly content: string
  readonly status: "pending" | "in_progress" | "completed"
  readonly activeForm: string
}

/** How the line of a call reads: `▸ [icon] Verbe   sujet   badge   ●`. */
export interface ToolLook {
  readonly kind: ToolKind
  readonly verb: VerbKey
  /** What it works on, in one line; empty when nothing says it better than the verb. */
  readonly subject: string
  /** A short fact of its call or result, `null` when it has none to tell. */
  readonly badge: ToolBadge | null
}

/** The facts a call's line may end with. */
export type ToolBadge =
  | { readonly kind: "exit"; readonly code: number }
  /** I ran its command myself instead of Claude ("Run it myself"). */
  | { readonly kind: "mine"; readonly end: CommandEnd | null }
  | { readonly kind: "lines"; readonly count: number }
  | { readonly kind: "results"; readonly count: number }
  | { readonly kind: "todos"; readonly done: number; readonly total: number }

/** What Claude Code puts before the name of a tool Daive gives a session. */
const DAIVE_TOOL_PREFIX = "mcp__daive__"

type Input = Readonly<Record<string, unknown>>

const recordOf = (input: unknown): Input =>
  typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Input) : {}

const stringOf = (input: Input, key: string): string => {
  const value = input[key]
  return typeof value === "string" ? value : ""
}

/** `path` relative to `cwd` when it is inside, as written otherwise. */
export const relativePath = (path: string, cwd: string): string => {
  const base = cwd.endsWith("/") ? cwd : `${cwd}/`
  return path.startsWith(base) ? path.slice(base.length) : path
}

/**
 * The command I ran myself instead of a Bash call of Claude's ("Run it myself"), as its
 * result tells it; `null` for a call Claude Code ran, or one not run.
 */
export const ranByMeOf = (result: ToolResult | null): RanCommand | null =>
  result === null || !result.isError ? null : ranCommandOf(result.text, { anywhere: true })

/**
 * Whether a call failed, as its result tells: an error, but a command I ran myself in its place
 * that ended well (its result is Claude Code's refusal of the call, with what my run printed).
 */
export const isFailedResult = (result: ToolResult): boolean => {
  if (!result.isError) return false
  const mine = ranByMeOf(result)
  return (
    mine === null || (mine.end !== null && !(mine.end._tag === "Exited" && mine.end.code === 0))
  )
}

/**
 * The exit code Claude Code puts in a failed command's output, if it says one (a denied call has
 * none: it never ran).
 */
export const exitCodeOf = (result: ToolResult | null): number | null => {
  if (result === null || !result.isError) return null
  const match = /exit code (\d+)/i.exec(result.text)
  return match === null ? null : Number(match[1])
}

/** The todos of a `TodoWrite` call. */
export const todosOf = (input: unknown): ReadonlyArray<Todo> => {
  const todos = recordOf(input).todos
  if (!Array.isArray(todos)) return []
  return todos.flatMap((one: unknown): ReadonlyArray<Todo> => {
    const todo = recordOf(one)
    const content = stringOf(todo, "content")
    const status = todo.status
    if (content === "") return []
    if (status !== "pending" && status !== "in_progress" && status !== "completed") return []
    return [{ content, status, activeForm: stringOf(todo, "activeForm") || content }]
  })
}

const lines = (text: string) => (text === "" ? 0 : text.split("\n").length)

/** `mcp__server__tool` as `server › tool`. */
const mcpSubject = (tool: string) => {
  const [, server = "", ...rest] = tool.split("__")
  return `${server} › ${rest.join("__")}`
}

/**
 * The one registry of how a call reads: the same for a live conversation and one read
 * back from Claude Code's transcript. A plugin's `toolCards` draws the body of its tools; the line
 * stays this one.
 */
export const lookOf = (
  tool: string,
  input: unknown,
  result: ToolResult | null,
  cwd: string,
): ToolLook => {
  const args = recordOf(input)
  const path = relativePath(stringOf(args, "file_path") || stringOf(args, "notebook_path"), cwd)
  switch (tool) {
    case "Bash":
    case "PowerShell": {
      const mine = ranByMeOf(result)
      const code = mine === null ? exitCodeOf(result) : null
      return {
        kind: "shell",
        verb: "verbShell",
        subject: stringOf(args, "command").split("\n")[0] ?? "",
        badge:
          mine !== null
            ? { kind: "mine", end: mine.end }
            : code === null
              ? null
              : { kind: "exit", code },
      }
    }
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { kind: "edit", verb: "verbEdit", subject: path, badge: null }
    case "Write":
      return {
        kind: "write",
        verb: "verbWrite",
        subject: path,
        badge: { kind: "lines", count: lines(stringOf(args, "content")) },
      }
    case "Read": {
      const offset = typeof args.offset === "number" ? args.offset : null
      const limit = typeof args.limit === "number" ? args.limit : null
      return {
        kind: "read",
        verb: "verbRead",
        subject: offset === null || limit === null ? path : `${path}:${offset}–${offset + limit}`,
        badge: null,
      }
    }
    case "Grep":
    case "Glob": {
      const where = stringOf(args, "path")
      const found =
        result === null || result.isError ? null : result.text.split("\n").filter(Boolean).length
      return {
        kind: "search",
        verb: "verbSearch",
        subject:
          where === "" || where === "."
            ? stringOf(args, "pattern")
            : `${stringOf(args, "pattern")} · ${relativePath(where, cwd)}`,
        badge: found === null ? null : { kind: "results", count: found },
      }
    }
    case "WebFetch":
      return { kind: "web", verb: "verbFetch", subject: stringOf(args, "url"), badge: null }
    case "WebSearch":
      return { kind: "web", verb: "verbWebSearch", subject: stringOf(args, "query"), badge: null }
    case "TodoWrite": {
      const todos = todosOf(input)
      // The step under way, else the next: what the plan is at.
      const at =
        todos.find((todo) => todo.status === "in_progress") ??
        todos.find((todo) => todo.status === "pending")
      const finished = todos.length > 0 && at === undefined
      return {
        kind: "todos",
        // Every step done: the line says so, not "Plans" with nothing after it.
        verb: finished ? "verbTodosDone" : "verbTodos",
        subject: at?.content ?? "",
        badge: {
          kind: "todos",
          done: todos.filter((todo) => todo.status === "completed").length,
          total: todos.length,
        },
      }
    }
    case "Task":
    case "Agent":
      return {
        kind: "subagent",
        verb: "verbSubagent",
        subject: stringOf(args, "description"),
        badge: null,
      }
    case "AskUserQuestion":
      return { kind: "question", verb: "verbQuestion", subject: "", badge: null }
    case "ExitPlanMode":
      return { kind: "plan", verb: "verbPlan", subject: "", badge: null }
    case "Skill":
      return {
        kind: "skill",
        verb: "verbSkill",
        subject: `/${stringOf(args, "skill") || stringOf(args, "command")}`,
        badge: null,
      }
    default:
      return tool.startsWith("mcp__")
        ? { kind: "mcp", verb: "verbMcp", subject: mcpSubject(tool), badge: null }
        : { kind: "other", verb: "verbOther", subject: tool, badge: null }
  }
}

/** The before and after of an edit call, for its diff; `null` for another call. */
export const editOf = (
  input: unknown,
): ReadonlyArray<{ readonly before: string; readonly after: string }> | null => {
  const args = recordOf(input)
  if (Array.isArray(args.edits)) {
    return args.edits.map((one: unknown) => {
      const edit = recordOf(one)
      return { before: stringOf(edit, "old_string"), after: stringOf(edit, "new_string") }
    })
  }
  if (!("old_string" in args) && !("new_source" in args)) return null
  return [
    {
      before: stringOf(args, "old_string"),
      after: stringOf(args, "new_string") || stringOf(args, "new_source"),
    },
  ]
}

/** The language of a file for its code block, from its extension. */
export const languageOf = (path: string): string | undefined => {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  switch (extension) {
    case "ts":
    case "tsx":
    case "mts":
      return "typescript"
    case "js":
    case "jsx":
    case "mjs":
      return "javascript"
    case "json":
      return "json"
    case "md":
      return "markdown"
    case "py":
      return "python"
    case "sh":
      return "bash"
    case "css":
      return "css"
    case "html":
      return "html"
    case "yml":
    case "yaml":
      return "yaml"
    case "go":
      return "go"
    case "rs":
      return "rust"
    default:
      return undefined
  }
}

/** A step of the plan; `id` is the number Claude Code gives a task, `null` for a `TodoWrite` one. */
interface Step extends Todo {
  readonly id: string | null
}

/**
 * The number Claude Code gave a task it created, as the result of `TaskCreate` tells it (its
 * object, or its sentence); `null` when the result says none.
 */
const createdIdOf = (result: ToolResult | null): string | null => {
  if (result === null) return null
  try {
    const task = recordOf(recordOf(JSON.parse(result.text)).task)
    const id = task.id
    if (typeof id === "string" && id !== "") return id
    if (typeof id === "number") return String(id)
  } catch {
    // Not an object: a sentence, read below.
  }
  return /\btask\s+#?(\d+)/i.exec(result.text)?.[1] ?? null
}

const taskIdOf = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : ""

/** A call of the conversation, as its plan reads it. */
export interface PlanCall {
  readonly tool: string
  readonly input: unknown
  /** Its result, when it has one: `TaskCreate` tells the number of the task it made. */
  readonly result?: ToolResult | null
}

/**
 * The plan of the conversation: what its calls of `TodoWrite` (the whole list, each time),
 * `TaskCreate` (one step more) and `TaskUpdate` (a step's status or words, by its number) leave.
 * Shown above the composer while a step is not done. A task without a number its result can tell
 * takes the next one in the order it was created; an update of a task it never saw leaves no plan
 * to trust, so none.
 */
export const planOf = (
  calls: ReadonlyArray<PlanCall>,
): {
  readonly todos: ReadonlyArray<Todo>
  readonly done: number
  readonly current: Todo | null
} | null => {
  let steps: ReadonlyArray<Step> = []
  let created = 0
  let lost = false
  for (const call of calls) {
    const args = recordOf(call.input)
    const result = call.result ?? null
    if (call.tool === "TodoWrite") {
      steps = todosOf(call.input).map((todo) => ({ ...todo, id: null }))
      created = 0
      lost = false
    } else if (call.tool === "TaskCreate") {
      const subject = stringOf(args, "subject")
      if (subject === "" || result?.isError) continue
      created += 1
      steps = [
        ...steps,
        {
          content: subject,
          status: "pending",
          activeForm: stringOf(args, "activeForm") || subject,
          id: createdIdOf(result) ?? String(created),
        },
      ]
    } else if (call.tool === "TaskUpdate") {
      if (result?.isError) continue
      const id = taskIdOf(args.taskId)
      const at = steps.findIndex((step) => step.id === id)
      if (at === -1) {
        lost = true
        continue
      }
      const step = steps[at]
      if (step === undefined) continue
      if (args.status === "deleted") {
        steps = steps.filter((_, index) => index !== at)
        continue
      }
      const status = args.status
      const subject = stringOf(args, "subject")
      const next: Step = {
        ...step,
        content: subject === "" ? step.content : subject,
        activeForm: stringOf(args, "activeForm") || (subject === "" ? step.activeForm : subject),
        status:
          status === "pending" || status === "in_progress" || status === "completed"
            ? status
            : step.status,
      }
      steps = steps.map((one, index) => (index === at ? next : one))
    }
  }
  if (lost) return null
  const todos: ReadonlyArray<Todo> = steps.map(({ content, status, activeForm }) => ({
    content,
    status,
    activeForm,
  }))
  const done = todos.filter((todo) => todo.status === "completed").length
  if (todos.length === 0 || done === todos.length) return null
  return {
    todos,
    done,
    current:
      todos.find((todo) => todo.status === "in_progress") ??
      todos.find((todo) => todo.status === "pending") ??
      null,
  }
}

/**
 * A plugin's own words for its tool, as the catalog tells them: the label of the session tool the
 * plugin gave (`SessionToolInfo`), or of the operation a tool derives from (`OperationInfo`), for
 * the tool `tool` as Claude Code names it (`mcp__daive__<name>`). `null` for a tool the catalog
 * has no words for: the line then reads its raw name. A web `toolCards` label wins over it.
 */
export const daiveToolLabelOf = (
  tool: string,
  catalog: {
    readonly tools: ReadonlyArray<Pick<SessionToolInfo, "name" | "label">>
    readonly operations: ReadonlyArray<Pick<OperationInfo, "id" | "label">>
  } | null,
): Text | null => {
  if (catalog === null || !tool.startsWith(DAIVE_TOOL_PREFIX)) return null
  const name = tool.slice(DAIVE_TOOL_PREFIX.length)
  const own = catalog.tools.find((one) => one.name === name)?.label
  if (own !== undefined && own !== null) return own
  return catalog.operations.find((one) => operationToolName(one.id) === name)?.label ?? null
}
