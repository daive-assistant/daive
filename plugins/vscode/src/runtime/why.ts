/**
 * « Why is this line here? » in a window of VS Code: a bar of 2 px on the lines Claude wrote, its
 * words at the end of the cursor's line only, and the hover of those lines with three links: Show
 * in the conversation, Show the change, Ask about these lines. Claude's words are text, never
 * Markdown nor a link. Recomputed 150 ms after the last keystroke, for the visible files only.
 */
import { realpathSync } from "node:fs"
import type {
  DecorationOptions,
  Disposable,
  MarkdownString,
  TextDocument,
  TextEditor,
  VsCodeApi,
} from "./api.ts"
import { beforeTextOf, type Mark, markAt, marksOf, type Trail } from "./marks.ts"
import type { FromEditor, WireEdit } from "./wire.ts"

/** Shows the edit's sentence in the conversation (`Show`, then `?at=<seq>` in the page). */
export const SHOW_COMMAND = "daive.show"
/** Compares the file with itself, the edit's `after` put back to its `before`. */
export const CHANGE_COMMAND = "daive.showChange"
/** Writes `@<file>#<from>-<to> (turn N) ` in my message. */
export const ASK_COMMAND = "daive.ask"
/** Opens the « why » of the cursor's line (`⌥⇧D`). */
export const WHY_COMMAND = "daive.why"

/** The commands a hover's links may run: the only ones its Markdown trusts. */
export const WHY_LINKS = [SHOW_COMMAND, CHANGE_COMMAND, ASK_COMMAND] as const

/** The scheme of the file as it was before an edit. */
export const BEFORE_SCHEME = "daive-before"

/** The words of `vscode.companion` this file says: each is in the package's `words.json`. */
export const WHY_WORDS = [
  "why.head",
  "why.line",
  "why.said",
  "why.asked",
  "why.show",
  "why.change",
  "why.ask",
  "why.before",
  "linesGone",
  "noSession",
] as const

/** How long after the last keystroke the marks are made again. */
const RECOMPUTE_AFTER = 150
/** The most characters of Claude's words at the end of a line. */
const LINE_WORDS_MAX = 60
/** How many files as they were before an edit are kept for their comparison. */
const BEFORE_KEPT = 16

/** A word of the package, its `{name}`s filled. */
type Word = (key: string, params?: Readonly<Record<string, string>>) => string

/** `text` on one line, cut to `max` characters with an ellipsis. Pure. */
export const shortOf = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`
}

/** The hour and minute of `at`, as the clock of this machine says them. Pure. */
export const timeOf = (at: number): string => {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

/** What is written at the end of the cursor's line: « Claude · turn 4 · The body is sent… ». */
export const lineWordsOf = (word: Word, edit: WireEdit): string =>
  word("why.line", {
    turn: String(edit.turn),
    text: shortOf(
      edit.why.said === "claude" ? edit.why.text : word("why.asked", { text: edit.why.text }),
      LINE_WORDS_MAX,
    ),
  })

/** A link of the hover: `command:<id>?<its arguments>`. Pure. */
export const commandLinkOf = (command: string, args: unknown): string =>
  `command:${command}?${encodeURIComponent(JSON.stringify([args]))}`

/** Our words as the text of a Markdown link. */
const linkText = (text: string) => text.replace(/[\\[\]()*_`<>]/g, (char) => `\\${char}`)

/** What a link of the hover points at: a file, and a line of a mark in it. */
interface Target {
  readonly file: string
  readonly line: number
}

const isTarget = (value: unknown): value is Target =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { readonly file?: unknown }).file === "string" &&
  typeof (value as { readonly line?: unknown }).line === "number"

export interface WhyOptions {
  readonly api: VsCodeApi
  readonly word: Word
  /** The trail as the window keeps it now. */
  readonly trail: () => Trail
  /** Sends `message` to the Daive of `session`; whether one took it. */
  readonly send: (session: string, message: FromEditor) => boolean
  /** Says `key` in the status bar. */
  readonly say: (key: string, params?: Readonly<Record<string, string>>) => void
}

export interface Why extends Disposable {
  /** Draws the marks again: the trail changed. */
  readonly refresh: () => void
  /** The marks of `document` now. */
  readonly marksOf: (document: TextDocument) => ReadonlyArray<Mark>
}

/** The marks, in every visible editor of a file. */
export const startWhy = (options: WhyOptions): Why => {
  const { api, word } = options
  const disposables: Array<Disposable> = []
  const reals = new Map<string, string>()
  const cache = new Map<string, { readonly version: number; readonly marks: ReadonlyArray<Mark> }>()
  const before = new Map<string, string>()
  let next = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const accent = new api.ThemeColor("editorGutter.addedBackground")
  const bar = api.window.createTextEditorDecorationType({
    isWholeLine: true,
    borderWidth: "0 0 0 2px",
    borderStyle: "solid",
    borderColor: accent,
    overviewRulerColor: accent,
    overviewRulerLane: 1,
  })
  const words = api.window.createTextEditorDecorationType({
    after: {
      color: new api.ThemeColor("editorCodeLens.foreground"),
      margin: "0 0 0 3em",
      fontStyle: "italic",
    },
  })
  disposables.push(bar, words)

  /** `path` with its links followed, kept: the trail's files and the editor's may differ. */
  const realOf = (path: string): string => {
    const known = reals.get(path)
    if (known !== undefined) return known
    let real = path
    try {
      real = realpathSync(path)
    } catch {
      // Gone: compared as it is.
    }
    if (reals.size > 1_000) reals.clear()
    reals.set(path, real)
    return real
  }

  const editsOf = (path: string): ReadonlyArray<WireEdit> => {
    const real = realOf(path)
    return options
      .trail()
      .edits.filter(({ edit }) => edit.file === path || realOf(edit.file) === real)
      .map(({ edit }) => edit)
  }

  const marksOfDocument = (document: TextDocument): ReadonlyArray<Mark> => {
    if (document.uri.scheme !== "file") return []
    const key = document.uri.fsPath
    const known = cache.get(key)
    if (known !== undefined && known.version === document.version) return known.marks
    const marks = marksOf(document.getText(), editsOf(key))
    cache.set(key, { version: document.version, marks })
    return marks
  }

  const hoverOf = (file: string, mark: Mark): MarkdownString => {
    const { edit } = mark
    const target: Target = { file, line: mark.from }
    const hover = new api.MarkdownString()
    hover.isTrusted = { enabledCommands: [...WHY_LINKS] }
    hover.appendText(
      word("why.head", {
        turn: String(edit.turn),
        time: timeOf(edit.at),
        title: options.trail().titles[edit.session] ?? "",
      }),
    )
    hover.appendMarkdown("\n\n")
    hover.appendText(
      edit.why.said === "claude"
        ? word("why.said", { text: edit.why.text })
        : word("why.asked", { text: edit.why.text }),
    )
    hover.appendMarkdown("\n\n")
    hover.appendMarkdown(
      [
        [word("why.show"), SHOW_COMMAND],
        [word("why.change"), CHANGE_COMMAND],
        [word("why.ask"), ASK_COMMAND],
      ]
        .map(
          ([label, command]) =>
            `[${linkText(label ?? "")}](${commandLinkOf(command ?? "", target)})`,
        )
        .join(" · "),
    )
    return hover
  }

  /** The words at the end of the cursor's line, when a mark holds it. */
  const paintWords = (editor: TextEditor, marks: ReadonlyArray<Mark>) => {
    const line = editor.selection.active.line
    const mark = markAt(marks, line + 1)
    if (mark === undefined || line >= editor.document.lineCount) {
      editor.setDecorations(words, [])
      return
    }
    const end = editor.document.lineAt(line).text.length
    editor.setDecorations(words, [
      {
        range: new api.Range(line, end, line, end),
        renderOptions: { after: { contentText: lineWordsOf(word, mark.edit) } },
      },
    ])
  }

  const paint = (editor: TextEditor) => {
    if (editor.document.uri.scheme !== "file") return
    const marks = marksOfDocument(editor.document)
    const file = editor.document.uri.fsPath
    editor.setDecorations(
      bar,
      marks.map(
        (mark): DecorationOptions => ({
          range: new api.Range(mark.from - 1, 0, mark.to - 1, 0),
          hoverMessage: hoverOf(file, mark),
        }),
      ),
    )
    paintWords(editor, marks)
  }

  const refresh = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    for (const editor of api.window.visibleTextEditors) paint(editor)
  }

  const later = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(refresh, RECOMPUTE_AFTER)
  }

  /** The mark a command acts on: its link's, else the one under the active editor's cursor. */
  const markOf = async (
    args: ReadonlyArray<unknown>,
  ): Promise<{ readonly document: TextDocument; readonly mark: Mark } | null> => {
    const [given] = args
    if (isTarget(given)) {
      const document = await api.workspace.openTextDocument(api.Uri.file(given.file))
      const mark = markAt(marksOfDocument(document), given.line)
      return mark === undefined ? null : { document, mark }
    }
    const editor = api.window.activeTextEditor
    if (editor === undefined) return null
    const mark = markAt(marksOfDocument(editor.document), editor.selection.active.line + 1)
    return mark === undefined ? null : { document: editor.document, mark }
  }

  /** A file of the scheme `daive-before`, its content kept for its comparison. */
  const beforeUri = (path: string, content: string) => {
    const id = String(++next)
    before.set(id, content)
    for (const old of before.keys()) {
      if (before.size <= BEFORE_KEPT) break
      before.delete(old)
    }
    return api.Uri.parse(`${BEFORE_SCHEME}:${encodeURI(path)}?${id}`)
  }

  const sendOrSay = (session: string, message: FromEditor) => {
    if (!options.send(session, message)) options.say("noSession")
  }

  disposables.push(
    api.workspace.registerTextDocumentContentProvider(BEFORE_SCHEME, {
      provideTextDocumentContent: (uri) => before.get(uri.query),
    }),
    api.commands.registerCommand(SHOW_COMMAND, async (...args) => {
      const found = await markOf(args)
      if (found === null) return
      const { edit } = found.mark
      sendOrSay(edit.session, { _tag: "Show", session: edit.session, seq: edit.seq })
    }),
    api.commands.registerCommand(ASK_COMMAND, async (...args) => {
      const found = await markOf(args)
      if (found === null) return
      const { edit, from, to } = found.mark
      sendOrSay(edit.session, {
        _tag: "Mention",
        file: found.document.uri.fsPath,
        from,
        to,
        turn: edit.turn,
      })
    }),
    api.commands.registerCommand(CHANGE_COMMAND, async (...args) => {
      const found = await markOf(args)
      if (found === null) return
      const { document, mark } = found
      const path = document.uri.fsPath
      const name = path.split("/").at(-1) ?? path
      const title = word("why.before", { file: name, turn: String(mark.edit.turn) })
      const was = beforeTextOf(document.getText(), mark.edit)
      if (was !== null) {
        await api.commands.executeCommand("vscode.diff", beforeUri(path, was), document.uri, title)
        return
      }
      // The edit is no longer whole in the file: its own two sides.
      await api.commands.executeCommand(
        "vscode.diff",
        beforeUri(path, mark.edit.before ?? ""),
        beforeUri(path, mark.edit.after),
        title,
      )
    }),
    api.commands.registerCommand(WHY_COMMAND, () =>
      api.commands.executeCommand("editor.action.showHover"),
    ),
    api.window.onDidChangeVisibleTextEditors(() => refresh()),
    api.window.onDidChangeTextEditorSelection(({ textEditor }) => {
      if (textEditor.document.uri.scheme !== "file") return
      paintWords(textEditor, marksOfDocument(textEditor.document))
    }),
    api.workspace.onDidChangeTextDocument(({ document }) => {
      if (api.window.visibleTextEditors.some((editor) => editor.document === document)) later()
    }),
  )
  refresh()

  return {
    refresh: () => {
      cache.clear()
      refresh()
    },
    marksOf: marksOfDocument,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer)
      for (const disposable of disposables) disposable.dispose()
      cache.clear()
      before.clear()
    },
  }
}
