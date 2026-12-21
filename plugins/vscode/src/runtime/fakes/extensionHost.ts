/**
 * The sandbox's extension host: it loads the Daive extension as its package ships it
 * (`extension.cjs`, then `main.js`) and hands it a fake `vscode` that follows `runtime/api.ts`:
 * documents read from the disk, the editor shown, its selection, the status bar, the commands, a
 * comparison, and the git extension's `toGitUri`. No hook of `node:module`: `extension.cjs` runs as
 * CommonJS does, with a `require` that gives `vscode` the fake.
 *
 * What it does goes to `<user-home>/extension-host.jsonl`, one JSON object a line with its folder
 * (`decorated`: the marks an editor shows, their words and hover); what a test asks of it is read
 * from `<user-home>/extension-host-commands.jsonl` (`{ command, args? }` runs a command,
 * `{ focus: true }` gives the window the focus, `{ cursor: <line> }` moves the active editor's
 * cursor, `{ touch: true }` is a key of mine in the active editor, `{ dirty: <file> }` gives a file
 * text I have not saved, `{ click: <text> }` clicks the status bar item whose text has `<text>`,
 * `{ diagnostics: { file, items: [{ line, message, severity?, source? }] } }` gives a file the
 * problems a language server would, `line` from 1 and `severity` `0` (an error) by default), each
 * line once. The status bar items it shows are told as `statusItem` events. An open document is read again when its file changes on the disk. It stops when no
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
  readonly query: string
  toString(): string
}

const fileUri = (path: string): Uri => ({
  scheme: "file",
  fsPath: path,
  query: "",
  toString: () => `file://${path}`,
})

/** `scheme:path?query`, as `Uri.parse` reads it. */
const parseUri = (value: string): Uri => {
  const colon = value.indexOf(":")
  const rest = value.slice(colon + 1)
  const question = rest.indexOf("?")
  const path = decodeURI(question === -1 ? rest : rest.slice(0, question))
  return {
    scheme: value.slice(0, colon),
    fsPath: path,
    query: question === -1 ? "" : rest.slice(question + 1),
    toString: () => value,
  }
}

class ThemeColor {
  readonly id: string
  constructor(id: string) {
    this.id = id
  }
}

/** Text as Markdown: `appendText` escapes what Markdown would read. */
class MarkdownString {
  value: string
  isTrusted?: boolean | { readonly enabledCommands: ReadonlyArray<string> }
  constructor(value = "") {
    this.value = value
  }
  appendText(value: string): MarkdownString {
    this.value += value.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&")
    return this
  }
  appendMarkdown(value: string): MarkdownString {
    this.value += value
    return this
  }
  appendCodeblock(value: string, language = ""): MarkdownString {
    this.value += `\n\`\`\`${language}\n${value}\n\`\`\`\n`
    return this
  }
}

interface Document {
  readonly uri: Uri
  isDirty: boolean
  version: number
  text: string
  readonly lineCount: number
  lineAt(line: number): { readonly text: string }
  getText(): string
}

const documentOf = (path: string): Document => {
  const document: Document = {
    uri: fileUri(path),
    isDirty: false,
    version: 1,
    text: readFileSync(path, "utf8"),
    get lineCount() {
      return this.text.split(/\r?\n/).length
    },
    lineAt(line) {
      return { text: this.text.split(/\r?\n/)[line] ?? "" }
    },
    getText() {
      return this.text
    },
  }
  return document
}

interface DecorationType {
  readonly key: string
  dispose(): void
}

interface DecorationOptions {
  readonly range: Range
  readonly renderOptions?: { readonly after?: { readonly contentText?: string } }
  readonly hoverMessage?: MarkdownString
}

interface Editor {
  readonly document: Document
  selection: Selection
  revealRange(range: Range, revealType?: number): void
  setDecorations(type: DecorationType, options: ReadonlyArray<DecorationOptions | Range>): void
}

const linesOfRange = (range: Range) => ({ from: range.start.line + 1, to: range.end.line + 1 })

const documents = new Map<string, Document>()
const editors = new Map<string, Editor>()
const commands = new Map<string, (...args: Array<unknown>) => unknown>()
const contents = new Map<string, { provideTextDocumentContent(uri: Uri): string | undefined }>()
const windowState = emitter<{ readonly focused: boolean }>()
const activeEditor = emitter<Editor | undefined>()
const visibleEditors = emitter<ReadonlyArray<Editor>>()
const selectionChanged = emitter<{ readonly textEditor: Editor; readonly kind?: number }>()
const documentChanged = emitter<{ readonly document: Document }>()
const diagnosticsChanged = emitter<{ readonly uris: ReadonlyArray<Uri> }>()

interface Diagnostic {
  readonly range: Range
  readonly message: string
  readonly severity: number
  readonly source?: string
}

/** The problems of each file, as a test gave them. */
const diagnostics = new Map<string, ReadonlyArray<Diagnostic>>()
let active: Editor | undefined
let decorationTypes = 0

const editorOf = (document: Document): Editor => {
  const known = editors.get(document.uri.fsPath)
  if (known !== undefined) return known
  const editor: Editor = {
    document,
    selection: new Selection(0, 0, 0, 0),
    revealRange: (range) => log({ event: "revealed", ...linesOfRange(range) }),
    setDecorations: (type, options) =>
      log({
        event: "decorated",
        file: document.uri.fsPath,
        type: type.key,
        marks: options.map((option) =>
          option instanceof Range
            ? { ...linesOfRange(option), text: null, hover: null }
            : {
                ...linesOfRange(option.range),
                text: option.renderOptions?.after?.contentText ?? null,
                hover: option.hoverMessage?.value ?? null,
                trusted: option.hoverMessage?.isTrusted ?? null,
              },
        ),
      }),
  }
  editors.set(document.uri.fsPath, editor)
  return editor
}

/** Moves the cursor of `editor` to `line` (from 1). */
const moveCursor = (editor: Editor, line: number) => {
  editor.selection = new Selection(line - 1, 0, line - 1, 0)
  selectionChanged.fire({ textEditor: editor })
}

interface Command {
  readonly command: string
  readonly title: string
  readonly arguments?: ReadonlyArray<unknown>
}

interface StatusItem {
  text: string
  command: string | Command | undefined
  visible: boolean
}

const statusItems = new Map<number, StatusItem>()
let statusItemsMade = 0

/** A button of the status bar: every change of it is told, whole. */
const makeStatusItem = (): StatusItem & {
  show(): void
  hide(): void
  dispose(): void
} => {
  const id = ++statusItemsMade
  const state: StatusItem = { text: "", command: undefined, visible: false }
  statusItems.set(id, state)
  const tell = () => log({ event: "statusItem", id, ...state })
  return {
    get text() {
      return state.text
    },
    set text(value: string) {
      state.text = value
      tell()
    },
    get command() {
      return state.command
    },
    set command(value: string | Command | undefined) {
      state.command = value
      tell()
    },
    get visible() {
      return state.visible
    },
    show: () => {
      state.visible = true
      tell()
    },
    hide: () => {
      state.visible = false
      tell()
    },
    dispose: () => {
      state.visible = false
      statusItems.delete(id)
      tell()
    },
  }
}

const vscode = {
  version: "1.151.0",
  env: { appName: "Visual Studio Code" },
  Uri: { file: fileUri, parse: parseUri },
  Selection,
  Range,
  ThemeColor,
  MarkdownString,
  StatusBarAlignment: { Left: 1, Right: 2 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  window: {
    get activeTextEditor() {
      return active
    },
    get visibleTextEditors() {
      return active === undefined ? [] : [active]
    },
    state: { focused: true },
    terminals: [] as ReadonlyArray<unknown>,
    showTextDocument: (
      document: Document,
      options?: { readonly selection?: Selection; readonly preserveFocus?: boolean },
    ) => {
      const editor = editorOf(document)
      editor.selection = options?.selection ?? new Selection(0, 0, 0, 0)
      const changed = active !== editor
      active = editor
      log({
        event: "shown",
        file: document.uri.fsPath,
        ...linesOfRange(editor.selection),
        focus: options?.preserveFocus !== true,
      })
      if (changed) {
        activeEditor.fire(editor)
        visibleEditors.fire([editor])
      }
      selectionChanged.fire({ textEditor: editor })
      return Promise.resolve(editor)
    },
    setStatusBarMessage: (text: string, hideAfterTimeout: number) => {
      log({ event: "status", text, for: hideAfterTimeout })
      return { dispose: () => undefined }
    },
    createStatusBarItem: () => makeStatusItem(),
    createTextEditorDecorationType: (options: unknown) => {
      const key = `decoration-${++decorationTypes}`
      log({ event: "decorationType", key, options })
      return { key, dispose: () => undefined }
    },
    onDidChangeWindowState: windowState.event,
    onDidChangeActiveTextEditor: activeEditor.event,
    onDidChangeVisibleTextEditors: visibleEditors.event,
    onDidChangeTextEditorSelection: selectionChanged.event,
  },
  workspace: {
    workspaceFolders: [{ uri: fileUri(folder) }],
    get textDocuments() {
      return [...documents.values()]
    },
    openTextDocument: (uri: Uri) => {
      try {
        const known = documents.get(uri.fsPath)
        if (known !== undefined) return Promise.resolve(known)
        const document = documentOf(uri.fsPath)
        documents.set(uri.fsPath, document)
        return Promise.resolve(document)
      } catch (error) {
        return Promise.reject(error)
      }
    },
    registerTextDocumentContentProvider: (
      scheme: string,
      provider: { provideTextDocumentContent(uri: Uri): string | undefined },
    ) => {
      contents.set(scheme, provider)
      return { dispose: () => contents.delete(scheme) }
    },
    onDidChangeWorkspaceFolders: emitter<unknown>().event,
    onDidChangeTextDocument: documentChanged.event,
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
        const contentOf = (uri: Uri) =>
          uri.scheme === "file"
            ? null
            : (contents.get(uri.scheme)?.provideTextDocumentContent(uri) ?? null)
        log({
          event: "diff",
          left: left.toString(),
          file: right.fsPath,
          title,
          leftText: contentOf(left),
          rightText: contentOf(right),
          ...(options?.selection === undefined ? {} : linesOfRange(options.selection)),
        })
        return Promise.resolve(undefined)
      }
      if (command === "setContext") {
        const [key, value] = rest as [string, unknown]
        log({ event: "context", key, value })
        return Promise.resolve(undefined)
      }
      if (command === "workbench.files.action.compareWithSaved") {
        log({ event: "compare", file: active?.document.uri.fsPath ?? null })
        return Promise.resolve(undefined)
      }
      if (command === "editor.action.showHover") {
        log({
          event: "hover",
          line: active === undefined ? null : active.selection.active.line + 1,
        })
        return Promise.resolve(undefined)
      }
      const callback = commands.get(command)
      return callback === undefined
        ? Promise.reject(new Error(`no command ${command}`))
        : Promise.resolve(callback(...rest))
    },
  },
  languages: {
    getDiagnostics: (uri: Uri): ReadonlyArray<Diagnostic> => diagnostics.get(uri.fsPath) ?? [],
    onDidChangeDiagnostics: diagnosticsChanged.event,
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
                  query: ref,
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
      readonly args?: ReadonlyArray<unknown>
      readonly focus?: boolean
      readonly cursor?: number
      readonly touch?: boolean
      readonly dirty?: string
      readonly click?: string
      readonly diagnostics?: {
        readonly file: string
        readonly items: ReadonlyArray<{
          readonly line: number
          readonly message: string
          readonly severity?: number
          readonly source?: string
        }>
      }
    }
    if (asked.folder !== undefined && asked.folder !== folder) continue
    if (asked.focus === true) windowState.fire({ focused: true })
    if (asked.cursor !== undefined && active !== undefined) moveCursor(active, asked.cursor)
    // A key of mine: the keyboard moved the selection.
    if (asked.touch === true && active !== undefined) {
      selectionChanged.fire({ textEditor: active, kind: 1 })
    }
    // Text of mine not saved in a file: the disk's is not read over it.
    if (asked.dirty !== undefined) {
      const path = asked.dirty
      void vscode.workspace.openTextDocument(fileUri(path)).then((document) => {
        document.isDirty = true
        document.text += "// mine\n"
        document.version++
        documentChanged.fire({ document })
        log({ event: "dirtied", file: path })
      })
    }
    if (asked.diagnostics !== undefined) {
      const { file, items } = asked.diagnostics
      diagnostics.set(
        file,
        items.map((item) => ({
          range: new Range(item.line - 1, 0, item.line - 1, 1),
          message: item.message,
          severity: item.severity ?? 0,
          ...(item.source === undefined ? {} : { source: item.source }),
        })),
      )
      diagnosticsChanged.fire({ uris: [fileUri(file)] })
      log({ event: "diagnosed", file, count: items.length })
    }
    if (asked.click !== undefined) {
      const text = asked.click
      const item = [...statusItems.values()].find(
        (one) => one.visible && one.command !== undefined && one.text.includes(text),
      )
      const command = typeof item?.command === "string" ? { command: item.command } : item?.command
      if (command !== undefined) {
        const args = "arguments" in command ? (command.arguments ?? []) : []
        vscode.commands.executeCommand(command.command, ...args).then(
          () => log({ event: "ran", command: command.command }),
          (error: unknown) =>
            log({ event: "failed", command: command.command, error: String(error) }),
        )
      }
    }
    if (asked.command !== undefined) {
      vscode.commands.executeCommand(asked.command, ...(asked.args ?? [])).then(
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

/** Reads again each open document whose file changed on the disk, as VS Code does. */
const readAgain = () => {
  for (const document of documents.values()) {
    if (document.isDirty) continue
    let text: string
    try {
      text = readFileSync(document.uri.fsPath, "utf8")
    } catch {
      continue
    }
    if (text === document.text) continue
    document.text = text
    document.version++
    log({ event: "changed", file: document.uri.fsPath, version: document.version })
    documentChanged.fire({ document })
  }
}

setInterval(() => {
  const alive = daiveAlive()
  if (alive) readAgain()
  if (alive) runCommands()
  if (alive) seenDaive = true
  if (!folderThere()) void stop()
  else if (!alive && (seenDaive || Date.now() - started > FIRST_DAIVE_WITHIN)) void stop()
  else if (Date.now() - started > AT_MOST) void stop()
}, 100)
