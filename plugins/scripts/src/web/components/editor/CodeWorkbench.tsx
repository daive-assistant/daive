import type { InputSpec } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Popover,
  type TsDiagnostic,
  TsEditor,
  type TsEditorCommand,
  type TsEditorHandle,
  type TsFile,
} from "@daive/sdk/ui"
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  FileCode,
  LoaderCircle,
  PanelRightOpen,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, type RefObject, useCallback, useMemo, useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { inputDeclarationsOf } from "../../../shared/declarations.ts"
import type { ScriptTypes } from "../../../shared/rpcs.ts"
import {
  CORE_SCRIPT_MODULE,
  SCRIPT_PROGRAM,
  scriptModuleOf,
  writesOf,
} from "../../../shared/script.ts"
import type { Draft } from "../../model/draft.ts"
import { type LibraryEntry, snippetOf, takesDaive } from "../../model/library.ts"
import { FunctionsExplorer } from "./FunctionsExplorer.tsx"

const FUNCTIONS_KEY = "daive.scripts.functions"

const readFunctionsOpen = (): boolean => {
  try {
    return localStorage.getItem(FUNCTIONS_KEY) !== "closed"
  } catch {
    return true
  }
}

const writeFunctionsOpen = (open: boolean) => {
  try {
    localStorage.setItem(FUNCTIONS_KEY, open ? "open" : "closed")
  } catch {
    // Storage refused: the column stays as it is for this page.
  }
}

/** The file of the global type `Input`: `<name>.input.d.ts`, or `input.d.ts` for a new script. */
const isInputFile = (path: string): boolean => path.endsWith("input.d.ts")

/**
 * The declarations every file of the script sees, its `Input` typed from the inputs as I write
 * them rather than as they were saved.
 */
const filesOf = (
  types: ScriptTypes | null,
  inputs: ReadonlyArray<InputSpec>,
): ReadonlyArray<TsFile> =>
  (types?.files ?? []).map((file) =>
    isInputFile(file.path) ? { path: file.path, content: inputDeclarationsOf(inputs) } : file,
  )

export interface CodeWorkbenchProps {
  readonly draft: Draft
  readonly onCode: (code: string) => void
  /** The program's path for the language service: what its model is named by. */
  readonly path: string
  /** What `ListScriptTypes` gave; `null` while it loads. */
  readonly types: ScriptTypes | null
  readonly typesFailed: boolean
  readonly diagnostics: ReadonlyArray<TsDiagnostic> | null
  readonly onDiagnostics: (diagnostics: ReadonlyArray<TsDiagnostic>) => void
  readonly commands: ReadonlyArray<TsEditorCommand>
  /** Whether the buffer holds changes not saved. */
  readonly dirty: boolean
  readonly editor: RefObject<TsEditorHandle | null>
  /** In the file's bar, before the diagnostics: what the page adds (the starters of a new script). */
  readonly tools?: ReactNode
}

/**
 * "Code", the workbench: the file's bar (its name, its TypeScript errors), Monaco with the
 * language service of the modules the script imports, and the "Functions" column beside it.
 */
export const CodeWorkbench = ({
  draft,
  onCode,
  path,
  types,
  typesFailed,
  diagnostics,
  onDiagnostics,
  commands,
  dirty,
  editor,
  tools,
}: CodeWorkbenchProps) => {
  const t = useT(ScriptMessages)
  const [functionsOpen, setFunctionsOpen] = useState(readFunctionsOpen)
  const toggleFunctions = (open: boolean) => {
    setFunctionsOpen(open)
    writeFunctionsOpen(open)
  }
  const inputs = draft.file.inputs
  const files = useMemo(() => filesOf(types, inputs), [types, inputs])
  const libraries = types?.libraries ?? null

  const insert = useCallback(
    (entry: LibraryEntry, specifier: string) => {
      const via =
        specifier === scriptModuleOf(CORE_SCRIPT_MODULE) && takesDaive(draft.code)
          ? "daive"
          : "import"
      const { snippet, imports } = snippetOf(entry, via)
      editor.current?.insertSnippet(
        snippet,
        imports === null ? undefined : { name: imports, specifier },
      )
    },
    [draft.code, editor],
  )
  const insertSnippet = useCallback(
    (snippet: string, imports: string, specifier: string) =>
      editor.current?.insertSnippet(snippet, { name: imports, specifier }),
    [editor],
  )
  const declared = useMemo(() => writesOf(draft.file), [draft.file])

  return (
    <div className="flex h-full min-h-0 min-w-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-subtle bg-surface px-3">
          <FileCode aria-hidden className="size-3.5 text-tertiary" />
          <span className="font-mono text-mono-sm text-primary">{SCRIPT_PROGRAM}</span>
          {dirty ? (
            <span
              aria-hidden
              title={t("editor.stateModified")}
              className="size-1.5 rounded-full bg-accent"
            />
          ) : null}
          <span className="ml-auto" />
          {tools}
          <DiagnosticsButton
            diagnostics={typesFailed ? [] : diagnostics}
            onGo={(one) => editor.current?.reveal(one.line, one.column)}
          />
          {functionsOpen ? null : (
            <Button
              variant="ghost"
              size="sm"
              icon={PanelRightOpen}
              onClick={() => toggleFunctions(true)}
            >
              {t("functions.show")}
            </Button>
          )}
        </div>
        <TsEditor
          ref={editor}
          className="min-h-0 flex-1"
          value={draft.code}
          onChange={onCode}
          path={path}
          libraries={libraries ?? []}
          files={files}
          onDiagnostics={onDiagnostics}
          commands={commands}
          aria-label={t("editor.codeEditor")}
        />
      </div>
      {functionsOpen ? (
        <div className="hidden w-[300px] shrink-0 lg:flex xl:w-[320px]">
          <FunctionsExplorer
            libraries={libraries}
            failed={typesFailed}
            onInsert={insert}
            onSnippet={insertSnippet}
            declared={declared}
            onClose={() => toggleFunctions(false)}
          />
        </div>
      ) : null}
    </div>
  )
}

/** "2 errors · 1 warning", or "No errors": a click lists them, each goes to its line. */
const DiagnosticsButton = ({
  diagnostics,
  onGo,
}: {
  readonly diagnostics: ReadonlyArray<TsDiagnostic> | null
  readonly onGo: (diagnostic: TsDiagnostic) => void
}) => {
  const t = useT(ScriptMessages)
  const [open, setOpen] = useState(false)
  if (diagnostics === null) {
    return (
      <span className="flex items-center gap-1.5 text-caption text-tertiary">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        {t("editor.diagnosticsChecking")}
      </span>
    )
  }
  const errors = diagnostics.filter((one) => one.severity === "error").length
  const warnings = diagnostics.filter((one) => one.severity === "warning").length
  if (errors + warnings === 0) {
    return (
      <span className="flex items-center gap-1.5 text-caption text-tertiary">
        <CircleCheck aria-hidden className="size-3.5 text-success" />
        {t("editor.diagnosticsNone")}
      </span>
    )
  }
  const sorted = diagnostics
    .filter((one) => one.severity !== "info")
    .toSorted((a, b) => a.line - b.line || a.column - b.column)
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      aria-label={t("editor.diagnosticsList")}
      className="w-[420px] p-1"
      trigger={
        <button
          type="button"
          className="flex h-7 items-center gap-2 rounded-md px-2 text-caption font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
        >
          {errors > 0 ? (
            <span className="flex items-center gap-1 text-danger">
              <CircleX aria-hidden className="size-3.5" />
              {t("editor.diagnosticsErrors", { count: errors })}
            </span>
          ) : null}
          {warnings > 0 ? (
            <span className="flex items-center gap-1 text-warning">
              <TriangleAlert aria-hidden className="size-3.5" />
              {t("editor.diagnosticsWarnings", { count: warnings })}
            </span>
          ) : null}
        </button>
      }
    >
      <ul className="flex max-h-72 flex-col overflow-y-auto">
        {sorted.map((one, index) => (
          <li key={index}>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onGo(one)
              }}
              aria-label={t("editor.diagnosticGo", { line: one.line })}
              className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              {one.severity === "error" ? (
                <CircleX aria-hidden className="mt-0.5 size-3.5 shrink-0 text-danger" />
              ) : (
                <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
              )}
              <span className="flex min-w-0 flex-col">
                <span className="text-small text-primary break-words">{one.message}</span>
                <span className="font-mono text-caption text-tertiary">
                  {t("editor.diagnosticAt", { line: one.line, column: one.column })}
                  {one.code === null ? "" : ` · TS${one.code}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  )
}
