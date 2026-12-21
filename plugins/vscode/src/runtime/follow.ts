/**
 * « Follow Claude », beside the conversation: at each edit Claude makes, the file is shown on its
 * lines, without taking the focus, once the disk is read again. It stops following as soon as I
 * touch the editor (a key, a click); `Follow Claude` in the status bar follows again. A document
 * with text I have not saved is never touched: the status bar says Claude changed it, and
 * `Compare` opens VS Code's comparison with the disk. Never in my own window.
 */
import { isAbsolute, join } from "node:path"
import type { Disposable, StatusBarItem, TextDocument, VsCodeApi } from "./api.ts"
import { editKeyOf, linesOfCall, type Mark } from "./marks.ts"
import type { WireEdit } from "./wire.ts"

/** Follows Claude again: the status bar's `Follow Claude`. */
export const FOLLOW_COMMAND = "daive.follow"
/** Stops following: the status bar's `Following Claude`. */
export const UNFOLLOW_COMMAND = "daive.unfollow"
/** Opens the comparison of a file with the disk: the status bar's `Compare`. */
export const COMPARE_COMMAND = "daive.compare"

/** VS Code's own command that compares the active editor with what is saved. */
const COMPARE_WITH_SAVED = "workbench.files.action.compareWithSaved"

/** The words of `vscode.companion` this file says: each is in the package's `words.json`. */
export const FOLLOW_WORDS = ["follow.on", "follow.off", "follow.changed", "follow.compare"] as const

/** How long the disk is waited for, at most, before the file is shown anyway. */
export const DISK_WITHIN = 1_500
/** How often the document is looked at while the disk is waited for. */
const DISK_EVERY = 50
/** `TextEditorRevealType.InCenter`. */
const IN_CENTER = 2
/** `StatusBarAlignment.Right` is the bigger of the two; a high priority puts the item first. */
const PRIORITY = 100
/** `TextEditorSelectionChangeKind`: what a person does, as opposed to a command. */
const KEYBOARD = 1
const MOUSE = 2

/**
 * The edits of `incoming` that are to be followed: new to the trail (`known`), and made after the
 * window was welcomed (`since`, in milliseconds): the others are what Daive replays. Pure.
 */
export const liveEditsOf = (
  known: ReadonlyArray<{ readonly edit: WireEdit }>,
  incoming: ReadonlyArray<WireEdit>,
  since: number,
): ReadonlyArray<WireEdit> => {
  const had = new Set(known.map(({ edit }) => editKeyOf(edit)))
  return incoming.filter((edit) => !had.has(editKeyOf(edit)) && edit.at >= since)
}

/**
 * What waits to be followed once `edits` came: an edit that has not started goes when a later one
 * on the same file comes, which shows that file as it is. Pure.
 */
export const pendingAfter = (
  pending: ReadonlyArray<WireEdit>,
  edits: ReadonlyArray<WireEdit>,
): ReadonlyArray<WireEdit> => {
  const files = new Set(edits.map((edit) => edit.file))
  return [...pending.filter((edit) => !files.has(edit.file)), ...edits]
}

export interface FollowOptions {
  readonly api: VsCodeApi
  /** A word of the package, its `{name}`s filled. */
  readonly word: (key: string, params?: Readonly<Record<string, string>>) => string
  /** Whether this window is beside the conversation: in my own window nothing follows. */
  readonly beside: boolean
  /** The marks Claude's edits have in `document` now. */
  readonly marksOf: (document: TextDocument) => ReadonlyArray<Mark>
}

export interface Follow extends Disposable {
  /** Edits that just came: followed, unless I stopped it or this is my own window. */
  readonly edits: (edits: ReadonlyArray<WireEdit>) => void
  /** Whether the window follows Claude now. */
  readonly following: () => boolean
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const nameOf = (path: string) => path.split("/").at(-1) ?? path

export const startFollow = (options: FollowOptions): Follow => {
  const { api, word } = options
  if (!options.beside) {
    return { edits: () => undefined, following: () => false, dispose: () => undefined }
  }
  const disposables: Array<Disposable> = []
  let on = true
  let disposed = false
  let pending: ReadonlyArray<WireEdit> = []
  let working = false

  const follows = api.window.createStatusBarItem(api.StatusBarAlignment.Right, PRIORITY)
  const notice = api.window.createStatusBarItem(api.StatusBarAlignment.Right, PRIORITY + 1)
  disposables.push(follows, notice)

  const drawFollows = (item: StatusBarItem) => {
    item.text = on ? `$(eye) ${word("follow.on")}` : `$(eye-closed) ${word("follow.off")}`
    item.command = on
      ? { command: UNFOLLOW_COMMAND, title: word("follow.on") }
      : { command: FOLLOW_COMMAND, title: word("follow.off") }
    item.show()
  }

  const setOn = (value: boolean) => {
    on = value
    drawFollows(follows)
    if (!on) pending = []
  }

  /** Says that Claude changed `path` where I have unsaved text; `Compare` opens the comparison. */
  const say = (path: string) => {
    notice.text = `$(warning) ${word("follow.changed", { file: nameOf(path) })} · ${word("follow.compare")}`
    notice.command = {
      command: COMPARE_COMMAND,
      title: word("follow.compare"),
      arguments: [path],
    }
    notice.show()
  }

  /** The lines of `edit` in `document`, waiting for the disk to be read again; `null` if never. */
  const linesOf = async (document: TextDocument, edit: WireEdit) => {
    const deadline = Date.now() + DISK_WITHIN
    while (true) {
      if (document.isDirty) return "unsaved" as const
      const lines = linesOfCall(options.marksOf(document), edit.toolUse)
      if (lines !== null) return lines
      if (Date.now() >= deadline || !on || disposed) return null
      await sleep(DISK_EVERY)
    }
  }

  const follow = async (edit: WireEdit) => {
    const root = api.workspace.workspaceFolders?.[0]?.uri.fsPath ?? ""
    const path = isAbsolute(edit.file) ? edit.file : join(root, edit.file)
    const document = await api.workspace.openTextDocument(api.Uri.file(path))
    const lines = await linesOf(document, edit)
    if (lines === "unsaved") return say(path)
    if (!on || disposed) return
    const last = Math.max(0, document.lineCount - 1)
    const selection =
      lines === null
        ? undefined
        : new api.Selection(
            Math.min(lines.from - 1, last),
            0,
            Math.min(lines.to - 1, last),
            document.lineAt(Math.min(lines.to - 1, last)).text.length,
          )
    const editor = await api.window.showTextDocument(document, {
      preserveFocus: true,
      preview: false,
      ...(selection === undefined ? {} : { selection }),
    })
    if (selection !== undefined) editor.revealRange(selection, IN_CENTER)
  }

  const work = async () => {
    if (working) return
    working = true
    try {
      while (on && !disposed) {
        const [next, ...rest] = pending
        if (next === undefined) return
        pending = rest
        await follow(next).catch(() => undefined)
      }
    } finally {
      working = false
    }
  }

  drawFollows(follows)
  disposables.push(
    api.commands.registerCommand(FOLLOW_COMMAND, () => setOn(true)),
    api.commands.registerCommand(UNFOLLOW_COMMAND, () => setOn(false)),
    api.commands.registerCommand(COMPARE_COMMAND, async (...args) => {
      const [path] = args
      notice.hide()
      if (typeof path !== "string") return
      const document = await api.workspace.openTextDocument(api.Uri.file(path))
      await api.window.showTextDocument(document, { preview: false })
      await api.commands.executeCommand(COMPARE_WITH_SAVED)
    }),
    // A key or a click of mine, in an editor: I am working there, Claude's file stays where it is.
    api.window.onDidChangeTextEditorSelection(({ kind }) => {
      if (on && (kind === KEYBOARD || kind === MOUSE)) setOn(false)
    }),
    api.workspace.onDidSaveTextDocument(() => notice.hide()),
  )

  return {
    edits: (edits) => {
      if (!on || disposed || edits.length === 0) return
      pending = pendingAfter(pending, edits)
      void work()
    },
    following: () => on,
    dispose: () => {
      disposed = true
      for (const disposable of disposables) disposable.dispose()
    },
  }
}
