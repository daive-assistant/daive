import {
  type CommandEnd,
  commandInputOf,
  commandOutputOf,
  ranCommandOf,
} from "../sessions/Command.ts"
import type { SessionEntry } from "../sessions/Session.ts"
import { plainLine } from "../values/plainText.ts"
import { type KnownChecks, type ReadCommand, readCommand } from "./checks.ts"
import {
  type CheckKind,
  type Outcome,
  type RanBy,
  RECEIPT_EDITED_AFTER_LIMIT,
  RECEIPT_LIST_LIMIT,
  type Receipt,
  type ReceiptCommand,
  type ReceiptFile,
  type ReceiptSignal,
  type ReceiptSummary,
  SUMMARY_EDITED_AFTER_LIMIT,
  type Unclear,
} from "./Receipt.ts"

/**
 * The receipts of a conversation, computed from its entries alone: no I/O, O(1) per entry. The
 * web computes one per turn (`receiptsOf`), the server keeps the summary; both call this.
 */
export interface ReceiptBook {
  readonly add: (entry: SessionEntry) => void
  /** The receipt of the turn added since the last call; what has no result by then is `cut`. */
  readonly closeTurn: () => Receipt
  readonly summary: () => ReceiptSummary
}

export interface ReceiptOptions {
  /** The session's folder: a path inside it is told relative to it. */
  readonly folder: string
  readonly known: KnownChecks
}

const EDIT_TOOLS: ReadonlySet<string> = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"])
const COMMAND_TOOLS: ReadonlySet<string> = new Set(["Bash", "PowerShell"])
const AGENT_TOOLS: ReadonlySet<string> = new Set(["Agent", "Task"])
const INERT_EXTENSIONS: ReadonlySet<string> = new Set(["md", "mdx", "txt", "rst", "adoc"])
const COMMAND_SHOWN = 200
const EXIT_CODE = /exit code (\d+)/i

const RANK: Readonly<Record<CheckKind, number>> = { test: 3, build: 2, typecheck: 2, lint: 1 }

/** A command as the book follows it: its outcome moves until it is known. */
interface Command {
  command: string
  by: RanBy
  read: ReadCommand
  outcome: Outcome | "pending"
  unclear: Unclear | null
  exitCode: number | null
  readonly seq: number
  at: number | null
  readonly background: boolean
}

type Call =
  | { readonly kind: "edit"; readonly path: string; readonly seq: number }
  | { readonly kind: "command"; readonly command: Command }
  | { readonly kind: "agent"; readonly background: boolean }

/** `path` with `.` and `..` resolved, `/` between its parts. */
const resolved = (path: string): string => {
  const absolute = path.startsWith("/")
  const parts: Array<string> = []
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (parts.length > 0 && parts.at(-1) !== "..") parts.pop()
      else if (!absolute) parts.push("..")
    } else parts.push(part)
  }
  return `${absolute ? "/" : ""}${parts.join("/")}`
}

/** Where `raw` is, told from `folder`: relative inside it, absolute outside. */
const placeOf = (
  raw: string,
  folder: string,
): { readonly path: string; readonly outside: boolean } => {
  const root = resolved(folder)
  const absolute = raw.startsWith("/") ? resolved(raw) : resolved(`${root}/${raw}`)
  if (root !== "/" && absolute.startsWith(`${root}/`)) {
    return { path: absolute.slice(root.length + 1), outside: false }
  }
  if (root === "/" && absolute !== "/") return { path: absolute.slice(1), outside: false }
  return { path: absolute, outside: true }
}

const isInert = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot > 0 && INERT_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
}

/** The path an edit names, its control and bidi characters removed: it is shown and kept as is. */
const pathInput = (input: unknown): string | null => {
  if (typeof input !== "object" || input === null) return null
  const record = input as Readonly<Record<string, unknown>>
  const raw = record.file_path ?? record.notebook_path
  const path = typeof raw === "string" ? plainLine(raw) : ""
  return path !== "" ? path : null
}

const field = (input: unknown, key: string): unknown =>
  typeof input === "object" && input !== null
    ? (input as Readonly<Record<string, unknown>>)[key]
    : undefined

/**
 * What my command's end says: `passed` and `failed` only when its code is the checks'. One that
 * ran while Claude worked (`overlapped`) is unclear whatever its code: it may have started before
 * an edit it would answer for.
 */
const myOutcome = (
  end: CommandEnd | null,
  read: ReadCommand,
  overlapped: boolean,
): Pick<Command, "outcome" | "unclear" | "exitCode"> => {
  if (end === null) return { outcome: "unclear", unclear: "noCode", exitCode: null }
  if (end._tag !== "Exited") return { outcome: "cut", unclear: null, exitCode: null }
  const coded = codeOutcome(end.code, read)
  return overlapped && read.checks.length > 0 && coded.unclear === null
    ? { ...coded, outcome: "unclear", unclear: "overlapped" }
    : coded
}

/** What an exit code says of a command. */
const codeOutcome = (
  code: number,
  read: ReadCommand,
): Pick<Command, "outcome" | "unclear" | "exitCode"> => {
  const check = read.checks.length > 0
  if (code === 0) {
    return !check || read.tells.pass
      ? { outcome: "passed", unclear: null, exitCode: 0 }
      : { outcome: "unclear", unclear: "piped", exitCode: 0 }
  }
  return !check || read.tells.fail
    ? { outcome: "failed", unclear: null, exitCode: code }
    : { outcome: "unclear", unclear: "piped", exitCode: code }
}

const isCheck = (command: Command) =>
  command.read.checks.length > 0 &&
  (command.outcome === "passed" || command.outcome === "failed" || command.outcome === "unclear")

const rankOf = (command: Command) => Math.max(0, ...command.read.checks.map((kind) => RANK[kind]))

/** The command of the highest rank among `commands`, the last at equal rank. */
const strongestOf = (commands: ReadonlyArray<Command>): Command | undefined =>
  commands.reduce<Command | undefined>(
    (best, command) => (best === undefined || rankOf(command) >= rankOf(best) ? command : best),
    undefined,
  )

const shown = (command: Command): ReceiptCommand => ({
  command: plainLine(command.command, COMMAND_SHOWN),
  by: command.by,
  checks: command.read.checks,
  outcome: command.outcome === "pending" ? "cut" : command.outcome,
  unclear: command.unclear,
  exitCode: command.exitCode,
  seq: command.seq,
  at: command.at,
  rerun: command.read.rerun,
})

interface Signal {
  readonly signal: ReceiptSignal
  readonly check: Command | null
  readonly weakerSince: boolean
  readonly subagentAfter: boolean
  /** The paths edited after `check`, the latest first, when stale. */
  readonly editedAfter: ReadonlyArray<string>
}

/** A book that follows one conversation, entry by entry. */
export const receiptBook = (options: ReceiptOptions): ReceiptBook => {
  const { folder, known } = options
  const calls = new Map<string, Call>()
  const denied = new Set<string>()
  const commands: Array<Command> = []
  /** Every file edited well, by its path. */
  const files = new Set<string>()
  /** The `seq` of the last result of an edit that counts, by its path. */
  const counting = new Map<string, number>()
  /** The result of the last edit that counts: `E`. */
  let lastEdit: number | null = null
  let subagentEnd: number | null = null
  let openAgents = 0
  /** A `!` command of a terminal whose output has not come yet. */
  let input: Command | null = null

  // The turn under way.
  let turnFiles = new Map<string, { file: ReceiptFile; order: number }>()
  let turnCommands: Array<Command> = []
  let costBefore: number | null = 0
  let turnCost: number | null = null
  let turnDuration: number | null = null
  let sawEnd = false
  let order = 0

  const addCommand = (command: Command) => {
    commands.push(command)
    turnCommands.push(command)
  }

  const cutPending = () => {
    for (const command of turnCommands) {
      if (command.outcome === "pending") command.outcome = "cut"
    }
    input = null
  }

  const signalOf = (): Signal => {
    const checks = commands.filter(isCheck)
    const quiet: Signal = {
      signal: "quiet",
      check: null,
      weakerSince: false,
      subagentAfter: false,
      editedAfter: [],
    }
    if (checks.length === 0) {
      return lastEdit === null ? quiet : { ...quiet, signal: "unchecked" }
    }
    const after = (command: Command) => lastEdit === null || command.seq > lastEdit
    const finishedAfter = (seq: number) =>
      openAgents > 0 || (subagentEnd !== null && subagentEnd > seq)
    const top = Math.max(...checks.map(rankOf))
    const strongest = checks.findLast((command) => rankOf(command) === top) ?? null
    const since = checks.filter(after)
    if (strongest !== null && !since.some((command) => rankOf(command) === top)) {
      const editedAfter = [...counting.entries()]
        .filter(([, seq]) => seq > strongest.seq)
        .sort(([, a], [, b]) => b - a)
        .map(([path]) => path)
      return {
        signal: "stale",
        check: strongest,
        weakerSince: since.length > 0,
        subagentAfter: finishedAfter(strongest.seq),
        editedAfter,
      }
    }
    // The last check of each kind since the last edit.
    const lastOfKind = new Set<Command>()
    for (const kind of ["test", "typecheck", "lint", "build"] as const) {
      const last = since.findLast((command) => command.read.checks.includes(kind))
      if (last !== undefined) lastOfKind.add(last)
    }
    const kept = since.filter((command) => lastOfKind.has(command))
    const earliest = Math.min(...kept.map((command) => command.seq))
    const subagentAfter = finishedAfter(earliest)
    // A failed or unclear test says more than a later lint.
    const failed = strongestOf(kept.filter((command) => command.outcome === "failed"))
    if (failed !== undefined) {
      return { signal: "failed", check: failed, weakerSince: false, subagentAfter, editedAfter: [] }
    }
    const unclear = strongestOf(kept.filter((command) => command.outcome === "unclear"))
    const best = kept.findLast((command) => rankOf(command) === top) ?? kept.at(-1) ?? null
    if (unclear !== undefined || subagentAfter) {
      return {
        signal: "unclear",
        check: unclear ?? best,
        weakerSince: false,
        subagentAfter,
        editedAfter: [],
      }
    }
    return { signal: "fresh", check: best, weakerSince: false, subagentAfter, editedAfter: [] }
  }

  const add = (entry: SessionEntry) => {
    const { event, seq } = entry
    const at = entry.rebuilt === true ? null : entry.at
    switch (event._tag) {
      case "UserMessage": {
        const output = commandOutputOf(event.text)
        if (input !== null && output !== null) {
          Object.assign(input, myOutcome(output.end, input.read, output.overlapped === true), {
            at,
          })
          input = null
          return
        }
        input = null
        const ran = ranCommandOf(event.text)
        if (ran !== null) {
          const read = readCommand(ran.command, known)
          addCommand({
            command: ran.command,
            by: "me",
            read,
            ...myOutcome(ran.end, read, ran.overlapped === true),
            seq,
            at,
            background: false,
          })
          return
        }
        const typed = commandInputOf(event.text)
        if (typed !== null) {
          const command: Command = {
            command: typed,
            by: "me",
            read: readCommand(typed, known),
            outcome: "pending",
            unclear: null,
            exitCode: null,
            seq,
            at: null,
            background: false,
          }
          addCommand(command)
          input = command
        }
        return
      }
      case "ToolUse": {
        // A call shown twice (asked again after a resume) stays the first.
        if (calls.has(event.id)) return
        if (EDIT_TOOLS.has(event.tool)) {
          const path = pathInput(event.input)
          if (path !== null) calls.set(event.id, { kind: "edit", path, seq })
          return
        }
        if (COMMAND_TOOLS.has(event.tool)) {
          const text = field(event.input, "command")
          if (typeof text !== "string") return
          const background = field(event.input, "run_in_background") === true
          const command: Command = {
            command: text,
            by: "claude",
            read: readCommand(text, known),
            outcome: background ? "unclear" : "pending",
            unclear: background ? "background" : null,
            exitCode: null,
            seq,
            at: null,
            background,
          }
          calls.set(event.id, { kind: "command", command })
          addCommand(command)
          return
        }
        if (AGENT_TOOLS.has(event.tool)) {
          const background = field(event.input, "run_in_background") === true
          // Run in the background, it ends only at its `TaskEnded`.
          if (background) openAgents++
          calls.set(event.id, { kind: "agent", background })
        }
        return
      }
      case "ToolResult": {
        const call = calls.get(event.id)
        if (call === undefined) return
        if (call.kind === "agent") {
          if (!call.background) subagentEnd = seq
          return
        }
        if (call.kind === "edit") {
          if (event.isError) return
          const place = placeOf(call.path, folder)
          const inert = isInert(place.path)
          const before = turnFiles.get(place.path)
          turnFiles.set(place.path, {
            file: {
              path: place.path,
              outside: place.outside,
              inert,
              edits: (before?.file.edits ?? 0) + 1,
              seq: call.seq,
              at,
            },
            order: order++,
          })
          files.add(place.path)
          if (!place.outside && !inert) {
            lastEdit = seq
            counting.set(place.path, seq)
          }
          return
        }
        const { command } = call
        if (command.background) return
        command.at = at
        const mine = ranCommandOf(event.text, { anywhere: true })
        if (mine !== null) {
          command.command = mine.command
          command.by = "me"
          command.read = readCommand(mine.command, known)
          Object.assign(command, myOutcome(mine.end, command.read, mine.overlapped === true))
          return
        }
        if (denied.has(event.id)) {
          Object.assign(command, { outcome: "notRun", unclear: null, exitCode: null })
          return
        }
        if (!event.isError) {
          Object.assign(command, codeOutcome(0, command.read))
          return
        }
        const code = EXIT_CODE.exec(event.text)
        Object.assign(
          command,
          code === null
            ? { outcome: "unclear", unclear: "noCode", exitCode: null }
            : codeOutcome(Number(code[1]), command.read),
        )
        return
      }
      case "TaskEnded": {
        const call = calls.get(event.toolUse ?? "")
        if (call === undefined) return
        if (call.kind === "agent" && call.background && event.kind === "agent") {
          calls.delete(event.toolUse ?? "")
          openAgents = Math.max(0, openAgents - 1)
          subagentEnd = seq
          return
        }
        if (call.kind !== "command" || !call.command.background || event.kind !== "shell") return
        calls.delete(event.toolUse ?? "")
        const { command } = call
        command.at = at
        Object.assign(
          command,
          event.state === "done"
            ? codeOutcome(0, command.read)
            : event.state === "stopped"
              ? { outcome: "cut", unclear: null, exitCode: null }
              : command.read.checks.length === 0 || command.read.tells.fail
                ? { outcome: "failed", unclear: null, exitCode: null }
                : { outcome: "unclear", unclear: "noCode", exitCode: null },
        )
        return
      }
      case "PermissionAnswered": {
        if (event.allowed) return
        denied.add(event.requestId)
        const call = calls.get(event.requestId)
        // Denied after its result came: what it gave back was the refusal.
        if (call?.kind === "command" && call.command.by === "claude" && !call.command.background) {
          if (call.command.outcome !== "pending") {
            Object.assign(call.command, { outcome: "notRun", unclear: null, exitCode: null })
          }
        }
        return
      }
      case "TurnFinished": {
        const share =
          event.costUsd === null || costBefore === null
            ? null
            : Math.max(0, event.costUsd - costBefore)
        costBefore = event.costUsd
        turnCost = sawEnd ? (turnCost === null || share === null ? null : turnCost + share) : share
        turnDuration =
          event.durationMs === null ? turnDuration : (turnDuration ?? 0) + event.durationMs
        sawEnd = true
        cutPending()
        return
      }
      default:
        return
    }
  }

  const closeTurn = (): Receipt => {
    cutPending()
    const signal = signalOf()
    const listedFiles = [...turnFiles.values()]
      .sort((a, b) => b.file.seq - a.file.seq || b.order - a.order)
      .map(({ file }) => file)
    const ran = turnCommands.filter((command) => command.outcome !== "notRun").length
    const failed = turnCommands.filter((command) => command.outcome === "failed").length
    const receipt: Receipt = {
      files: listedFiles.slice(0, RECEIPT_LIST_LIMIT),
      filesMore: Math.max(0, listedFiles.length - RECEIPT_LIST_LIMIT),
      commands: turnCommands.slice(0, RECEIPT_LIST_LIMIT).map(shown),
      commandsMore: Math.max(0, turnCommands.length - RECEIPT_LIST_LIMIT),
      ran,
      failed,
      signal: signal.signal,
      check: signal.check === null ? null : shown(signal.check),
      weakerSince: signal.weakerSince,
      editedAfter: signal.editedAfter.slice(0, RECEIPT_EDITED_AFTER_LIMIT),
      editedAfterCount: signal.editedAfter.length,
      subagentAfter: signal.subagentAfter,
      costUsd: sawEnd ? turnCost : null,
      durationMs: sawEnd ? turnDuration : null,
    }
    turnFiles = new Map()
    turnCommands = []
    turnCost = null
    turnDuration = null
    sawEnd = false
    return receipt
  }

  const summary = (): ReceiptSummary => {
    const signal = signalOf()
    const check = signal.check
    return {
      signal: signal.signal,
      files: files.size,
      ran: commands.filter((command) => command.outcome !== "notRun").length,
      failed: commands.filter((command) => command.outcome === "failed").length,
      editedAfter: signal.editedAfter.slice(0, SUMMARY_EDITED_AFTER_LIMIT),
      editedAfterCount: signal.editedAfter.length,
      check:
        check === null
          ? null
          : {
              checks: check.read.checks,
              outcome: check.outcome === "pending" ? "cut" : check.outcome,
              by: check.by,
              at: check.at,
            },
    }
  }

  return { add, closeTurn, summary }
}

/** One receipt per turn; `starts`: the `seq` each turn starts at, as the page cuts them (`turnsOf`). */
export const receiptsOf = (
  entries: ReadonlyArray<SessionEntry>,
  starts: ReadonlyArray<number>,
  options: ReceiptOptions,
): ReadonlyArray<Receipt> => {
  const book = receiptBook(options)
  const receipts: Array<Receipt> = []
  let next = 1
  for (const entry of entries) {
    while (next < starts.length && entry.seq >= (starts[next] ?? Number.POSITIVE_INFINITY)) {
      receipts.push(book.closeTurn())
      next++
    }
    book.add(entry)
  }
  while (receipts.length < starts.length) receipts.push(book.closeTurn())
  return receipts
}
