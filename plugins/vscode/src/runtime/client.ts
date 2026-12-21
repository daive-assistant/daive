import { randomUUID } from "node:crypto"
import { type FSWatcher, lstatSync, readdirSync, readFileSync, watch } from "node:fs"
import { createConnection, type Socket } from "node:net"
import { isAbsolute, join } from "node:path"
import type { Disposable, TextDocument, TextEditor, VsCodeApi } from "./api.ts"
import { liveEditsOf, startFollow } from "./follow.ts"
import { EMPTY_TRAIL, keepTrail, linesOfCall, type Trail } from "./marks.ts"
import { startProblems } from "./problems.ts"
import { startWhy } from "./why.ts"
import {
  type FromEditor,
  lineOf,
  lineReader,
  PROTOCOL,
  type ToEditor,
  toEditorOf,
  type WireOpenAt,
} from "./wire.ts"

/** The words of `vscode.companion` the runtime says itself: each is in the package's `words.json`. */
export const RUNTIME_WORDS = [
  "noSession",
  "openDaiveFirst",
  "command.mention",
  "linesGone",
] as const

/** The command that adds the selection, or the line, to my message (`⌥D`). */
export const MENTION_COMMAND = "daive.mention"

/** The command that goes back to Daive's composer (`⌘E` beside the conversation only). */
export const BACK_COMMAND = "daive.back"

/** The context key VS Code reads to bind `⌘E` beside the conversation alone. */
export const BESIDE_CONTEXT = "daive.beside"

/** How long a line of the status bar stays. */
const SAY_FOR = 4_000
/** How long after the last change the window says where it is (`At`). */
const AT_AFTER = 200
/** How often the rendezvous is read again, besides its watcher and the window's focus. */
const SCAN_EVERY = 5_000
/** `TextEditorRevealType.InCenter`. */
const IN_CENTER = 2
/** How long an `Open` of an edit's lines waits for the trail to know that edit. */
const TRAIL_WITHIN = 1_000
const TRAIL_EVERY = 50

/** What a Daive puts in the rendezvous. */
interface RendezvousFile {
  readonly version: number
  readonly pid: number
  readonly socket: string
}

/**
 * The folders the extension reads Daives in: the one `DAIVE_COMPANION_DIR` names (a sandbox's,
 * given to an editor started for it), else `daive-<uid>` of the temporary folder, and of `/tmp`
 * where Daive goes when a socket's path would be too long. Never a sandbox's on its own.
 */
export const rendezvousFoldersOf = (
  env: Readonly<Record<string, string | undefined>>,
  tmp: string,
  uid: number,
): ReadonlyArray<string> => {
  const given = env.DAIVE_COMPANION_DIR
  if (given !== undefined && given !== "") return [given]
  const name = `daive-${uid}`
  return [...new Set([`${tmp.replace(/\/+$/, "")}/${name}`, `/tmp/${name}`])]
}

/** Whether `folder` is mine and open to nobody else: a folder, not a link, mode `0700` at most. */
export const isPrivateFolder = (folder: string, uid: number): boolean => {
  try {
    const stat = lstatSync(folder)
    return stat.isDirectory() && stat.uid === uid && (stat.mode & 0o077) === 0
  } catch {
    return false
  }
}

/** A word of the package (`words.json`), its `{name}`s filled. */
export const wordOf = (
  words: Readonly<Record<string, string>>,
  key: string,
  params: Readonly<Record<string, string>> = {},
): string =>
  (words[key] ?? key).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? (params[name] ?? whole) : whole,
  )

/**
 * The lines a selection covers, from 1: the cursor's line when it selects nothing; a selection
 * that ends at the start of a line leaves that line out.
 */
export const linesOf = (selection: {
  readonly start: { readonly line: number; readonly character: number }
  readonly end: { readonly line: number; readonly character: number }
}): { readonly from: number; readonly to: number } => {
  const from = selection.start.line + 1
  const end =
    selection.end.line > selection.start.line && selection.end.character === 0
      ? selection.end.line
      : selection.end.line + 1
  return { from, to: Math.max(from, end) }
}

/** Whether the process `pid` still runs. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

const readRendezvous = (file: string): RendezvousFile | null => {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Partial<RendezvousFile>
    return value.version === 1 &&
      typeof value.pid === "number" &&
      typeof value.socket === "string" &&
      value.socket.startsWith("/")
      ? { version: 1, pid: value.pid, socket: value.socket }
      : null
  } catch {
    return null
  }
}

export interface CompanionOptions {
  readonly api: VsCodeApi
  /** The content hash of this package (its `package.json`'s `daive.hash`). */
  readonly hash: string
  readonly words: Readonly<Record<string, string>>
  readonly env: Readonly<Record<string, string | undefined>>
  readonly tmp: string
  readonly uid: number
}

/** A connection to one Daive. */
interface Link {
  readonly socket: Socket
  welcomed: boolean
  /** When Daive welcomed this window: what it edited before is history, not followed. */
  welcomedAt: number
}

/**
 * The extension at work in one window: it finds the Daives of the rendezvous, says hello to each
 * with its folders, opens what the one that holds them asks, and sends the selection (`⌥D`). It
 * never speaks to Claude: what it sends lands in my message, which I send.
 */
export const startCompanion = (options: CompanionOptions): Disposable => {
  const { api, words } = options
  const window = randomUUID()
  const beside = options.env.DAIVE_COMPANION_BESIDE === "1"
  const folders = rendezvousFoldersOf(options.env, options.tmp, options.uid)
  const links = new Map<string, Link>()
  /** The sockets whose Daive said `Bye`: not tried again until the window's folders change. */
  const refused = new Set<string>()
  const disposables: Array<Disposable> = []
  const watchers: Array<FSWatcher> = []
  let latestOpen = -1
  let trail: Trail = EMPTY_TRAIL
  /** The Daive (its socket) each session's trail came from: where its asks go back. */
  const sessionLinks = new Map<string, string>()
  let atTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  const say = (key: string, params: Readonly<Record<string, string>> = {}) => {
    api.window.setStatusBarMessage(wordOf(words, key, params), SAY_FOR)
  }

  const workspaceFolders = (): ReadonlyArray<string> =>
    (api.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath)

  const send = (link: Link, message: FromEditor) => {
    if (!link.socket.destroyed) link.socket.write(lineOf(message))
  }

  const welcomed = () => [...links.values()].filter((link) => link.welcomed)

  const sendToWelcomed = (message: FromEditor): boolean => {
    const all = welcomed()
    for (const link of all) send(link, message)
    return all.length > 0
  }

  const at = (): FromEditor => ({
    _tag: "At",
    file: api.window.activeTextEditor?.document.uri.fsPath ?? null,
    unsaved: api.workspace.textDocuments.filter((document) => document.isDirty).length,
    busy: api.window.terminals.length > 0 || api.debug.activeDebugSession !== undefined,
  })

  const tellAt = () => {
    if (atTimer !== undefined) clearTimeout(atTimer)
    atTimer = setTimeout(() => {
      atTimer = undefined
      sendToWelcomed(at())
    }, AT_AFTER)
  }

  /** The git extension's address of `file` at `ref`, `null` without git or a repository. */
  const gitUriOf = async (file: ReturnType<VsCodeApi["Uri"]["file"]>, ref: string) => {
    const git = api.extensions.getExtension("vscode.git")
    if (git === undefined) return null
    const exports = (git.isActive ? git.exports : await git.activate()) as {
      readonly getAPI?: (version: 1) => {
        readonly getRepository?: (uri: unknown) => unknown
        readonly toGitUri?: (uri: unknown, ref: string) => unknown
      }
    } | null
    const gitApi = exports?.getAPI?.(1)
    if (gitApi?.toGitUri === undefined || (gitApi.getRepository?.(file) ?? null) === null) {
      return null
    }
    return gitApi.toGitUri(file, ref)
  }

  /** Whether the trail knows the call `toolUse`; waits a moment for it when it does not yet. */
  const knows = async (toolUse: string): Promise<boolean> => {
    const deadline = Date.now() + TRAIL_WITHIN
    while (true) {
      if (trail.edits.some(({ edit }) => edit.toolUse === toolUse)) return true
      if (Date.now() >= deadline || disposed) return false
      await new Promise((resolve) => setTimeout(resolve, TRAIL_EVERY))
    }
  }

  /**
   * Where `target` is in `document` now: the lines of its edit (`toolUse`) where they are now,
   * even moved; `gone` when the trail knows that edit and none of its lines is left. Else its line.
   */
  const whereNow = async (
    document: TextDocument,
    target: WireOpenAt,
  ): Promise<{
    readonly line: number
    readonly endLine: number | null
    readonly gone: boolean
  }> => {
    const given = { line: target.line ?? 1, endLine: target.endLine, gone: false }
    if (target.toolUse === null || !(await knows(target.toolUse))) return given
    const lines = linesOfCall(why.marksOf(document), target.toolUse)
    return lines === null
      ? { ...given, gone: true }
      : { line: lines.from, endLine: lines.to, gone: false }
  }

  const open = async (link: Link, n: number, target: WireOpenAt, focus: boolean) => {
    latestOpen = n
    const answer = (ok: boolean, gone: boolean) => send(link, { _tag: "Opened", n, ok, gone })
    try {
      const root = workspaceFolders()[0] ?? ""
      const path = isAbsolute(target.file) ? target.file : join(root, target.file)
      const uri = api.Uri.file(path)
      const document = await api.workspace.openTextDocument(uri)
      // A later request came meanwhile: it wins.
      if (n !== latestOpen) return answer(true, false)
      const now = await whereNow(document, target)
      if (n !== latestOpen) return answer(true, false)
      const line = now.line
      const endLine = now.endLine
      const gone = now.gone || line > document.lineCount
      if (gone) say("linesGone")
      const first = Math.max(0, Math.min(line, document.lineCount) - 1)
      const last =
        endLine === null || gone
          ? first
          : Math.max(first, Math.min(endLine, document.lineCount) - 1)
      const column = Math.max(0, (target.column ?? 1) - 1)
      const selection =
        endLine === null || gone
          ? new api.Selection(first, gone ? 0 : column, first, gone ? 0 : column)
          : new api.Selection(first, 0, last, document.lineAt(last).text.length)
      if (target.diffWith !== null && !gone) {
        const before = await gitUriOf(uri, target.diffWith).catch(() => null)
        if (before !== null) {
          const name = path.split("/").at(-1) ?? path
          await api.commands.executeCommand(
            "vscode.diff",
            before,
            uri,
            `${name} (${target.diffWith})`,
            { selection, preserveFocus: !focus, preview: false },
          )
          return answer(true, false)
        }
      }
      const editor = await api.window.showTextDocument(document, {
        selection,
        preserveFocus: !focus,
        preview: false,
      })
      editor.revealRange(selection, IN_CENTER)
      answer(true, gone)
    } catch {
      answer(false, false)
    }
  }

  const receive = (key: string, link: Link, message: ToEditor) => {
    switch (message._tag) {
      case "Welcome":
        link.welcomed = true
        link.welcomedAt = Date.now()
        send(link, at())
        problems.again()
        return
      case "Bye":
        if (message.reason === "folder") refused.add(key)
        link.socket.end()
        return
      case "Open":
        if (link.welcomed) void open(link, message.n, message.at, message.focus)
        return
      case "Say":
        say(message.key, message.params)
        return
      case "Trail":
        if (!link.welcomed) return
        {
          const fresh = liveEditsOf(trail.edits, message.edits, link.welcomedAt)
          trail = keepTrail(trail, message)
          sessionLinks.set(message.session, key)
          why.refresh()
          problems.refresh()
          follow.edits(fresh)
        }
        return
      default:
        // What a later version says.
        return
    }
  }

  const connect = (key: string, socketPath: string) => {
    const socket = createConnection(socketPath)
    const link: Link = { socket, welcomed: false, welcomedAt: 0 }
    links.set(key, link)
    const reader = lineReader()
    socket.on("connect", () => {
      send(link, {
        _tag: "Hello",
        v: PROTOCOL,
        companion: options.hash,
        window,
        beside,
        folders: workspaceFolders(),
        app: api.env.appName,
      })
    })
    socket.on("data", (chunk: Buffer) => {
      const lines = reader.push(chunk)
      if (lines === null) {
        socket.destroy()
        return
      }
      for (const line of lines) {
        const message = toEditorOf(line)
        if (message !== null) receive(key, link, message)
      }
    })
    socket.on("error", () => socket.destroy())
    socket.on("close", () => {
      if (links.get(key) === link) links.delete(key)
    })
  }

  /** Reads the rendezvous: a hello to each Daive alive not yet reached. */
  const scan = () => {
    if (disposed) return
    for (const folder of folders) {
      if (!isPrivateFolder(folder, options.uid)) continue
      let names: ReadonlyArray<string> = []
      try {
        names = readdirSync(folder)
      } catch {
        continue
      }
      for (const name of names) {
        if (!/^[0-9a-f]{8}\.json$/.test(name)) continue
        const file = readRendezvous(join(folder, name))
        if (file === null || !alive(file.pid)) continue
        const key = file.socket
        if (links.has(key) || refused.has(key)) continue
        connect(key, file.socket)
      }
    }
  }

  const watchFolders = () => {
    for (const folder of folders) {
      try {
        const watcher = watch(folder, () => scan())
        watcher.on("error", () => watcher.close())
        watchers.push(watcher)
      } catch {
        // Not there yet: the next scan finds it.
      }
    }
  }

  const mention = (editor: TextEditor | undefined) => {
    if (editor === undefined) return
    const { from, to } = linesOf(editor.selection)
    const sent = sendToWelcomed({
      _tag: "Mention",
      file: editor.document.uri.fsPath,
      from,
      to,
      turn: null,
    })
    if (!sent) say("noSession")
  }

  const why = startWhy({
    api,
    word: (key, params) => wordOf(words, key, params),
    trail: () => trail,
    send: (session, message) => {
      const link = links.get(sessionLinks.get(session) ?? "")
      if (link?.welcomed === true) {
        send(link, message)
        return true
      }
      return sendToWelcomed(message)
    },
    say,
  })

  const follow = startFollow({
    api,
    word: (key, params) => wordOf(words, key, params),
    beside,
    marksOf: why.marksOf,
  })

  const problems = startProblems({ api, marksOf: why.marksOf, send: sendToWelcomed })

  disposables.push(
    why,
    follow,
    problems,
    api.commands.registerCommand(MENTION_COMMAND, () => mention(api.window.activeTextEditor)),
    // Beside the conversation, `⌘E` goes back to Daive's composer; in my own window it is not bound.
    api.commands.registerCommand(BACK_COMMAND, () => {
      if (beside && !sendToWelcomed({ _tag: "Back" })) say("openDaiveFirst")
    }),
    api.window.onDidChangeWindowState((state) => {
      if (state.focused) scan()
      tellAt()
    }),
    api.window.onDidChangeActiveTextEditor(() => tellAt()),
    api.workspace.onDidChangeTextDocument(() => tellAt()),
    api.workspace.onDidSaveTextDocument(() => tellAt()),
    api.workspace.onDidChangeWorkspaceFolders(() => {
      // Other folders: every Daive is asked again.
      refused.clear()
      for (const link of links.values()) link.socket.end()
      links.clear()
      scan()
    }),
  )
  if (beside) {
    Promise.resolve(api.commands.executeCommand("setContext", BESIDE_CONTEXT, true)).catch(
      () => undefined,
    )
  }
  watchFolders()
  const every = setInterval(scan, SCAN_EVERY)
  every.unref?.()
  scan()

  return {
    dispose: () => {
      disposed = true
      clearInterval(every)
      if (atTimer !== undefined) clearTimeout(atTimer)
      for (const watcher of watchers) watcher.close()
      for (const disposable of disposables) disposable.dispose()
      for (const link of links.values()) link.socket.destroy()
      links.clear()
    },
  }
}
