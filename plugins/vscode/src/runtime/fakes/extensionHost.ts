/**
 * The sandbox's extension host: it loads the Daive extension as its package ships it
 * (`extension.cjs`, then `main.js`) and hands it a fake `vscode` that follows `runtime/api.ts`:
 * documents read from the disk, the editor shown, its selection, the status bar, the commands, a
 * comparison, and the git extension's `toGitUri`. No hook of `node:module`: `extension.cjs` runs as
 * CommonJS does, with a `require` that gives `vscode` the fake.
 *
 * What it does goes to `<user-home>/extension-host.jsonl`, one JSON object a line with its folder;
 * what a test asks of it is read from `<user-home>/extension-host-commands.jsonl` (`{ command }`
 * runs a command, `{ focus: true }` gives the window the focus), each line once. It stops when no
 * Daive of its rendezvous (`DAIVE_COMPANION_DIR`) runs anymore, when its folder is gone, and after
 * 15 minutes at most: a test leaves no process behind.
 *
 * Started by the fake `code` (`code.ts`): `extensionHost --extension <folder> --folder <folder>`.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { compileFunction, constants } from "node:vm"

const LOG = join(homedir(), "extension-host.jsonl")
const COMMANDS = join(homedir(), "extension-host-commands.jsonl")
/** The longest a host lives. */
const AT_MOST = 15 * 60_000
/** How long it waits for a Daive before it gives up. */
const FIRST_DAIVE_WITHIN = 15_000

const option = (name: string): string => {
  const at = process.argv.indexOf(name)
  const value = at === -1 ? undefined : process.argv[at + 1]
  if (value === undefined) throw new Error(`extensionHost needs ${name}`)
  return value
}

const extension = option("--extension")
const folder = option("--folder")
const rendezvous = process.env.DAIVE_COMPANION_DIR ?? ""

const log = (event: Readonly<Record<string, unknown>>) =>
  appendFileSync(LOG, `${JSON.stringify({ folder, at: Date.now(), ...event })}\n`)

type Listener<T> = (event: T) => unknown

const emitter = <T>() => {
  const listeners = new Set<Listener<T>>()
  return {
    event: (listener: Listener<T>) => {
      listeners.add(listener)
      return { dispose: () => listeners.delete(listener) }
    },
    fire: (value: T) => {
      for (const listener of listeners) listener(value)
    },
  }
}

class Position {
  readonly line: number
  readonly character: number
  constructor(line: number, character: number) {
    this.line = line
    this.character = character
  }
}

class Range {
  readonly start: Position
  readonly end: Position
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number) {
    const forward = startLine < endLine || (startLine === endLine && startCharacter <= endCharacter)
    this.start = forward
      ? new Position(startLine, startCharacter)
      : new Position(endLine, endCharacter)
    this.end = forward
      ? new Position(endLine, endCharacter)
      : new Position(startLine, startCharacter)
  }
}

class Selection extends Range {
  readonly anchor: Position
  readonly active: Position
  constructor(
    anchorLine: number,
    anchorCharacter: number,
    activeLine: number,
    activeCharacter: number,
  ) {
    super(anchorLine, anchorCharacter, activeLine, activeCharacter)
    this.anchor = new Position(anchorLine, anchorCharacter)
    this.active = new Position(activeLine, activeCharacter)
  }
  get isEmpty(): boolean {
    return this.start.line === this.end.line && this.start.character === this.end.character
  }
}

interface Uri {
  readonly scheme: string
  readonly fsPath: string
  toString(): string
}

const fileUri = (path: string): Uri => ({
  scheme: "file",
  fsPath: path,
  toString: () => `file://${path}`,
})

interface Document {
  readonly uri: Uri
  isDirty: boolean
  readonly lineCount: number
  lineAt(line: number): { readonly text: string }
  getText(): string
}

const documentOf = (path: string): Document => {
  const text = readFileSync(path, "utf8")
  const lines = text.split(/\r?\n/)
  return {
    uri: fileUri(path),
    isDirty: false,
    lineCount: lines.length,
    lineAt: (line) => ({ text: lines[line] ?? "" }),
    getText: () => text,
  }
}

interface Editor {
  readonly document: Document
  selection: Selection
  revealRange(range: Range, revealType?: number): void
}

const linesOfRange = (range: Range) => ({ from: range.start.line + 1, to: range.end.line + 1 })

const documents = new Map<string, Document>()
const commands = new Map<string, (...args: Array<unknown>) => unknown>()
const windowState = emitter<{ readonly focused: boolean }>()
const activeEditor = emitter<Editor | undefined>()
let active: Editor | undefined

const vscode = {
  version: "1.151.0",
  env: { appName: "Visual Studio Code" },
  Uri: { file: fileUri },
  Selection,
  window: {
    get activeTextEditor() {
      return active
    },
    state: { focused: true },
    terminals: [] as ReadonlyArray<unknown>,
    showTextDocument: (
      document: Document,
      options?: { readonly selection?: Selection; readonly preserveFocus?: boolean },
    ) => {
      const selection = options?.selection ?? new Selection(0, 0, 0, 0)
      const editor: Editor = {
        document,
        selection,
        revealRange: (range) => log({ event: "revealed", ...linesOfRange(range) }),
      }
      active = editor
      log({
        event: "shown",
        file: document.uri.fsPath,
        ...linesOfRange(selection),
        focus: options?.preserveFocus !== true,
      })
      activeEditor.fire(editor)
      return Promise.resolve(editor)
    },
    setStatusBarMessage: (text: string, hideAfterTimeout: number) => {
      log({ event: "status", text, for: hideAfterTimeout })
      return { dispose: () => undefined }
    },
    onDidChangeWindowState: windowState.event,
    onDidChangeActiveTextEditor: activeEditor.event,
  },
  workspace: {
    workspaceFolders: [{ uri: fileUri(folder) }],
    get textDocuments() {
      return [...documents.values()]
    },
    openTextDocument: (uri: Uri) => {
      try {
        const document = documentOf(uri.fsPath)
        documents.set(uri.fsPath, document)
        return Promise.resolve(document)
      } catch (error) {
        return Promise.reject(error)
      }
    },
    onDidChangeWorkspaceFolders: emitter<unknown>().event,
    onDidChangeTextDocument: emitter<unknown>().event,
    onDidSaveTextDocument: emitter<Document>().event,
  },
  commands: {
    registerCommand: (command: string, callback: (...args: Array<unknown>) => unknown) => {
      commands.set(command, callback)
      return { dispose: () => commands.delete(command) }
    },
    executeCommand: (command: string, ...rest: Array<unknown>) => {
      if (command === "vscode.diff") {
        const [left, right, title, options] = rest as [
          Uri,
          Uri,
          string,
          { readonly selection?: Range } | undefined,
        ]
        log({
          event: "diff",
          left: left.toString(),
          file: right.fsPath,
          title,
          ...(options?.selection === undefined ? {} : linesOfRange(options.selection)),
        })
        return Promise.resolve(undefined)
      }
      const callback = commands.get(command)
      return callback === undefined
        ? Promise.reject(new Error(`no command ${command}`))
        : Promise.resolve(callback(...rest))
    },
  },
  extensions: {
    getExtension: (id: string) =>
      id !== "vscode.git"
        ? undefined
        : {
            isActive: true,
            activate: () => Promise.resolve(undefined),
            exports: {
              getAPI: () => ({
                getRepository: (uri: Uri) => (existsSync(join(folder, ".git")) ? { uri } : null),
                toGitUri: (uri: Uri, ref: string): Uri => ({
                  scheme: "git",
                  fsPath: uri.fsPath,
                  toString: () => `git:${uri.fsPath}?${ref}`,
                }),
              }),
            },
          },
  },
  debug: { activeDebugSession: undefined },
}

/** Whether a Daive of the rendezvous still runs. */
const daiveAlive = (): boolean => {
  let names: ReadonlyArray<string> = []
  try {
    names = readdirSync(rendezvous)
  } catch {
    return false
  }
  return names.some((name) => {
    if (!/^[0-9a-f]{8}\.json$/.test(name)) return false
    try {
      const { pid } = JSON.parse(readFileSync(join(rendezvous, name), "utf8")) as { pid?: unknown }
      if (typeof pid !== "number") return false
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  })
}

const folderThere = (): boolean => {
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}

/** Runs the lines of the commands file written since the last look. */
let readUpTo = existsSync(COMMANDS) ? statSync(COMMANDS).size : 0
const runCommands = () => {
  if (!existsSync(COMMANDS)) return
  const text = readFileSync(COMMANDS)
  if (text.length <= readUpTo) return
  const fresh = text.subarray(readUpTo).toString("utf8")
  const end = fresh.lastIndexOf("\n")
  if (end === -1) return
  readUpTo += Buffer.byteLength(fresh.slice(0, end + 1))
  for (const line of fresh.slice(0, end).split("\n")) {
    if (line.trim() === "") continue
    const asked = JSON.parse(line) as {
      readonly folder?: string
      readonly command?: string
      readonly focus?: boolean
    }
    if (asked.folder !== undefined && asked.folder !== folder) continue
    if (asked.focus === true) windowState.fire({ focused: true })
    if (asked.command !== undefined) {
      vscode.commands.executeCommand(asked.command).then(
        () => log({ event: "ran", command: asked.command }),
        (error: unknown) => log({ event: "failed", command: asked.command, error: String(error) }),
      )
    }
  }
}

const entry = join(extension, "extension.cjs")
const loaded: {
  exports: {
    activate?: (context: unknown) => unknown
    deactivate?: () => unknown
  }
} = { exports: {} }
const required = createRequire(entry)
const wrapper = compileFunction(
  readFileSync(entry, "utf8"),
  ["exports", "require", "module", "__filename", "__dirname"],
  { filename: entry, importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER },
)
wrapper(
  loaded.exports,
  (id: string) => (id === "vscode" ? vscode : required(id)),
  loaded,
  entry,
  dirname(entry),
)

const context = { subscriptions: [] as Array<{ dispose(): unknown }> }
const started = Date.now()
let seenDaive = false

/**
 * Stops, writing nothing: its Daive gone, the sandbox's home may be being removed, and a file
 * written there now would keep it from going.
 */
const stop = async () => {
  try {
    await loaded.exports.deactivate?.()
    for (const disposable of context.subscriptions) disposable.dispose()
  } finally {
    process.exit(0)
  }
}

Promise.resolve(loaded.exports.activate?.(context)).then(
  () => log({ event: "activated" }),
  (error: unknown) => {
    log({ event: "failed", error: String(error) })
    process.exit(1)
  },
)

setInterval(() => {
  const alive = daiveAlive()
  if (alive) runCommands()
  if (alive) seenDaive = true
  if (!folderThere()) void stop()
  else if (!alive && (seenDaive || Date.now() - started > FIRST_DAIVE_WITHIN)) void stop()
  else if (Date.now() - started > AT_MOST) void stop()
}, 100)
