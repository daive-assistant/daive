import { lazy, type Ref, Suspense } from "react"
import { cx } from "../internal/cx.ts"

/** A module the editor resolves by its specifier (`daive:gitlab`), from its file and source. */
export interface TsLibrary {
  readonly specifier: string
  /** Its file, absolute: imports relative to it resolve beside it. */
  readonly path: string
  readonly content: string
}

/** A file every file of the project sees (a declaration, `.d.ts`), or another file of it. */
export interface TsFile {
  /** Absolute. */
  readonly path: string
  readonly content: string
}

/** A problem TypeScript found in the file, where it is. */
export interface TsDiagnostic {
  readonly severity: "error" | "warning" | "info"
  readonly message: string
  /** 1-based. */
  readonly line: number
  readonly column: number
  /** TypeScript's code (`2304`), when it gives one. */
  readonly code: string | null
}

/** What a page may do with the editor once it is there. */
export interface TsEditorHandle {
  /**
   * Inserts `snippet` at the caret (a snippet in VS Code's syntax: `${1:name}` placeholders, Tab
   * to go through them), importing `importing.name` from `importing.specifier` first when the
   * file does not.
   */
  readonly insertSnippet: (
    snippet: string,
    importing?: { readonly name: string; readonly specifier: string },
  ) => void
  /** Moves the caret to `line` (1-based), `column`, and shows it. */
  readonly reveal: (line: number, column?: number) => void
  readonly focus: () => void
}

/** A key combination the editor answers instead of its own (`Mod+S`, `Mod+Enter`). */
export interface TsEditorCommand {
  readonly keys: string
  readonly run: () => void
}

export interface TsEditorProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** The file, absolute: what its relative imports resolve from. */
  readonly path: string
  /** The modules it imports by specifier, with their sources (their JSDoc is what completes). */
  readonly libraries?: ReadonlyArray<TsLibrary> | undefined
  /** The declarations every file sees, and the project's other files. */
  readonly files?: ReadonlyArray<TsFile> | undefined
  /** TypeScript's problems in the file, each time they change. */
  readonly onDiagnostics?: ((diagnostics: ReadonlyArray<TsDiagnostic>) => void) | undefined
  /** Keys the page answers while the caret is in the editor. */
  readonly commands?: ReadonlyArray<TsEditorCommand> | undefined
  readonly readOnly?: boolean | undefined
  readonly "aria-label": string
  readonly className?: string | undefined
  readonly ref?: Ref<TsEditorHandle> | undefined
}

const MonacoTsEditor = lazy(() => import("./MonacoTsEditor.tsx"))

const LINES = ["w-2/5", "w-3/5", "w-4/5", "w-1/2", "w-3/4", "w-2/3", "w-1/3", "w-3/5"] as const

/** Lines of code while the editor loads: the gutter and a few lines, a slow pulse. */
const CodeSkeleton = ({ className }: { readonly className?: string | undefined }) => (
  <div aria-busy className={cx("flex flex-col gap-2.5 bg-raised px-3 py-3", className)}>
    {LINES.map((width, index) => (
      <div key={index} className="flex items-center gap-4">
        <span className="w-5 text-right font-mono text-mono-sm text-disabled tabular-nums">
          {index + 1}
        </span>
        <span className={cx("h-3 animate-pulse rounded-sm bg-default", width)} />
      </div>
    ))}
  </div>
)

/**
 * A TypeScript editor with the language service: completion with the JSDoc of the modules it is
 * given, problems underlined as I type, hover, go to a definition, snippets. Monaco, loaded the
 * first time an editor shows (the pages that have none stay light), in the colors and the
 * fonts of the theme, followed when the theme changes.
 */
export const TsEditor = (props: TsEditorProps) => (
  <Suspense fallback={<CodeSkeleton className={props.className} />}>
    <MonacoTsEditor {...props} />
  </Suspense>
)
