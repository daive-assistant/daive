/**
 * The problems on the lines Claude wrote: the diagnostics of gravity « error » that VS Code's
 * language servers give a file (`languages.getDiagnostics`) and that fall on a marked line, told
 * to Daive per file (`Problems`) 250 ms after they change. Daive shows them above the composer of
 * the session; the extension says nothing itself. Only the files open in the window are read.
 */
import type { Diagnostic, Disposable, TextDocument, VsCodeApi } from "./api.ts"
import { type Mark, markAt } from "./marks.ts"
import type { FromEditor } from "./wire.ts"

/** How long after the problems of a file last changed they are told. */
export const PROBLEMS_AFTER = 250
/** The most characters of a problem's message (`FromEditor.Problems`). */
export const PROBLEM_MESSAGE_MAX = 300
/** The most problems told of one file. */
export const PROBLEMS_PER_FILE = 100

/** A problem on a line Claude wrote, as `Problems` carries it. */
export interface ProblemItem {
  /** From 1. */
  readonly line: number
  readonly message: string
  readonly source: string | null
}

/** `text` on one line, cut to `max` characters with an ellipsis. */
const cut = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`
}

/**
 * The errors of `diagnostics` (severity `error`) whose first line is one of `marks`, in the order
 * of the lines, `PROBLEMS_PER_FILE` at most, each message on one line of 300 characters at most.
 * Pure.
 */
export const problemsOf = (
  marks: ReadonlyArray<Mark>,
  diagnostics: ReadonlyArray<Diagnostic>,
  error: number,
): ReadonlyArray<ProblemItem> =>
  diagnostics
    .filter((diagnostic) => diagnostic.severity === error)
    .map(
      (diagnostic): ProblemItem => ({
        line: diagnostic.range.start.line + 1,
        message: cut(diagnostic.message, PROBLEM_MESSAGE_MAX),
        source:
          diagnostic.source === undefined || diagnostic.source === "" ? null : diagnostic.source,
      }),
    )
    .filter((problem) => problem.message !== "" && markAt(marks, problem.line) !== undefined)
    .toSorted((a, b) => a.line - b.line)
    .slice(0, PROBLEMS_PER_FILE)

export interface ProblemsOptions {
  readonly api: VsCodeApi
  /** The marks Claude's edits have in `document` now. */
  readonly marksOf: (document: TextDocument) => ReadonlyArray<Mark>
  /** Sends `message` to every Daive that welcomed the window; whether one took it. */
  readonly send: (message: FromEditor) => boolean
}

export interface Problems extends Disposable {
  /** The marks changed (the trail did): every open file is looked at again. */
  readonly refresh: () => void
  /** A Daive welcomed the window: what was told is told again. */
  readonly again: () => void
}

export const startProblems = (options: ProblemsOptions): Problems => {
  const { api } = options
  /** What was told of each file, as its line: told again only once it changes. */
  const told = new Map<string, string>()
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  const documentOf = (path: string): TextDocument | undefined =>
    api.workspace.textDocuments.find(
      (document) => document.uri.scheme === "file" && document.uri.fsPath === path,
    )

  const tell = () => {
    timer = undefined
    if (disposed) return
    const files = [...pending]
    pending.clear()
    for (const file of files) {
      const document = documentOf(file)
      const items =
        document === undefined
          ? []
          : problemsOf(
              options.marksOf(document),
              api.languages.getDiagnostics(document.uri),
              api.DiagnosticSeverity.Error,
            )
      const line = JSON.stringify(items)
      if ((told.get(file) ?? "[]") === line) continue
      // No Daive took it: told when one welcomes the window.
      if (!options.send({ _tag: "Problems", file, items })) continue
      if (items.length === 0) told.delete(file)
      else told.set(file, line)
    }
  }

  const later = (files: Iterable<string>) => {
    for (const file of files) pending.add(file)
    if (pending.size === 0 || disposed) return
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(tell, PROBLEMS_AFTER)
  }

  const everyFile = () => [
    ...told.keys(),
    ...api.workspace.textDocuments
      .filter((document) => document.uri.scheme === "file")
      .map((document) => document.uri.fsPath),
  ]

  const disposables: Array<Disposable> = [
    api.languages.onDidChangeDiagnostics(({ uris }) =>
      later(uris.filter((uri) => uri.scheme === "file").map((uri) => uri.fsPath)),
    ),
    api.workspace.onDidChangeTextDocument(({ document }) => {
      if (document.uri.scheme === "file") later([document.uri.fsPath])
    }),
  ]

  return {
    refresh: () => later(everyFile()),
    again: () => {
      told.clear()
      later(everyFile())
    },
    dispose: () => {
      disposed = true
      if (timer !== undefined) clearTimeout(timer)
      for (const disposable of disposables) disposable.dispose()
      told.clear()
      pending.clear()
    },
  }
}
