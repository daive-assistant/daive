/** What the server hands the compiler's process, as JSON on its input. */
export interface CompileJob {
  /** The files under `src/`, by path from the template's folder: texts, never read here. */
  readonly files: Readonly<Record<string, string>>
  /** The file whose default export is the view. */
  readonly view: string
  /** The project's packages a template may import, by name. */
  readonly packages: ReadonlyArray<string>
  /** The project's `package.json`: where they are found from. */
  readonly project: string
  /** The modules it is built with, as the server resolved them. */
  readonly modules: {
    /** `file:` URLs, imported by the process. */
    readonly bundler: string
    readonly tailwind: string
    /** Files, bundled. */
    readonly react: string
    readonly jsx: string
    readonly dom: string
    readonly reactDom: string
    readonly library: string
    /** Stylesheets, read. */
    readonly theme: string
    readonly tailwindCss: string
  }
}

/** Something wrong in a template's code, where it is when that is known. */
export interface CompileProblem {
  readonly file: string | null
  /** 1-based. */
  readonly line: number | null
  readonly column: number | null
  readonly message: string
}

/** What the process writes on its output, as JSON. */
export type CompileAnswer =
  | { readonly ok: true; readonly js: string; readonly css: string }
  | { readonly ok: false; readonly problems: ReadonlyArray<CompileProblem> }
