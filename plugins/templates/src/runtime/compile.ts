/**
 * The compiler of the templates, a process of its own: a job on its input, one JavaScript and one
 * CSS text on its output. It reads the template's code as text and never runs it: the sources are
 * in the job, what they import goes through `resolveImport`, and no configuration is looked for
 * (no `tsconfig.json`, no Tailwind `@config` nor `@plugin`). The one thing it reads on the disk
 * for a template is the code of the project's packages it imports: as text too, never run here.
 */
import { readFileSync } from "node:fs"
import { wordsOf } from "./classes.ts"
import { LIBRARY, resolveImport } from "./imports.ts"
import type { CompileAnswer, CompileJob, CompileProblem } from "./job.ts"

/** The modules of the bundle: where it starts, and the template's own files. */
const ENTRY = "\0daive:entry"
const NOT_LOADED = "\0daive:not-loaded"
const OWN = "\0daive:template/"

/** What is wrong in the template: told as a problem, never as a crash. */
class Problem extends Error {
  readonly at: Omit<CompileProblem, "message">
  constructor(message: string, at: Partial<CompileProblem> = {}) {
    super(message)
    this.at = { file: at.file ?? null, line: at.line ?? null, column: at.column ?? null }
  }
}

interface Bundler {
  readonly rolldown: (options: unknown) => Promise<{
    readonly generate: (options: unknown) => Promise<{
      readonly output: ReadonlyArray<{ readonly type: string; readonly code?: string }>
    }>
    readonly close: () => Promise<void>
  }>
}

/** What a hook of the bundler may ask it. */
interface Hook {
  readonly resolve: (
    source: string,
    importer: string,
    options: { readonly kind?: string | undefined; readonly skipSelf: boolean },
  ) => Promise<{ readonly id: string; readonly external?: unknown } | null>
  readonly getModuleInfo: (id: string) => {
    readonly importedIds: ReadonlyArray<string>
    readonly dynamicallyImportedIds: ReadonlyArray<string>
  } | null
}

interface Tailwind {
  readonly compile: (
    css: string,
    options: unknown,
  ) => Promise<{ readonly build: (words: ReadonlyArray<string>) => string }>
}

const ownPath = (id: string | undefined): string | null =>
  id?.startsWith(OWN) === true ? id.slice(OWN.length) : null

const typeOf = (path: string): string =>
  path.endsWith(".tsx") ? "tsx" : path.endsWith(".ts") ? "ts" : "json"

/** The first line of `text` that names `specifier` in quotes. */
const lineOf = (text: string, specifier: string): number | null => {
  const at = text
    .split("\n")
    .findIndex((line) => [`"${specifier}"`, `'${specifier}'`].some((one) => line.includes(one)))
  return at === -1 ? null : at + 1
}

/** The place of a module in its package, for a message: nothing of where the project is. */
const inPackage = (id: string): string => id.split(/[\\/]node_modules[\\/]/).at(-1) ?? id

/** What the bundler found of the project's packages, for one template. */
interface FromPackages {
  /** Every module that comes from a package, by id: they are bundled as any package is. */
  readonly ids: Set<string>
  /** The text of their stylesheets, by id. */
  readonly sheets: Map<string, string>
  /** The ids of `sheets`, in the order they are imported. */
  readonly order: Array<string>
}

/**
 * The template's modules, from the job alone; the bundler finds only those of React and of the
 * project's packages by itself.
 */
const templatePlugin = (job: CompileJob, found: FromPackages) => {
  const paths = new Set(Object.keys(job.files))
  const packages = new Set(job.packages)
  // One React for all: the library, the template and the packages.
  const modules: Readonly<Record<string, string>> = {
    react: job.modules.react,
    "react/jsx-runtime": job.modules.jsx,
    "react/jsx-dev-runtime": job.modules.jsx,
    "react-dom": job.modules.reactDom,
    "react-dom/client": job.modules.dom,
    [LIBRARY]: job.modules.library,
  }
  const fromPackage = <A extends { readonly id: string }>(resolved: A): A => {
    found.ids.add(resolved.id)
    return resolved
  }
  return {
    name: "daive-template",
    async resolveId(
      this: Hook,
      source: string,
      importer: string | undefined,
      asked?: { readonly kind?: string },
    ) {
      if (source === ENTRY) return ENTRY
      if (importer === ENTRY && source === job.view) return `${OWN}${job.view}`
      const options = { kind: asked?.kind, skipSelf: true }
      const from = ownPath(importer)
      if (from !== null) {
        const read = resolveImport(paths, packages, from, source)
        const at = { file: from, line: lineOf(job.files[from] ?? "", source) }
        if (read._tag === "Refused") throw new Problem(read.message, at)
        if (read._tag === "Own") return `${OWN}${read.path}`
        const module = modules[read.specifier]
        if (module !== undefined || read._tag === "Module") return module
        const resolved = await this.resolve(source, job.project, options)
        if (resolved === null || resolved.external) {
          throw new Problem(
            `"${source}" was not found: is "${read.name}" installed in the project, and has it this file?`,
            at,
          )
        }
        return fromPackage(resolved)
      }
      if (importer !== undefined && found.ids.has(importer)) {
        const module = modules[source]
        if (module !== undefined) return module
        const resolved = await this.resolve(source, importer, options)
        if (resolved !== null && !resolved.external) return fromPackage(resolved)
        // What it requires may be optional, tried and done without; what it imports is needed.
        if (asked?.kind !== "import-statement") return NOT_LOADED
        throw new Problem(
          `${inPackage(importer)} imports "${source}", which a view does not have: this package does not run in a browser alone.`,
        )
      }
      // What the SDK's components load on demand (every language's grammar) would all go in the one
      // script: it fails to load instead, which they do without.
      if (asked?.kind === "dynamic-import") return NOT_LOADED
      // React's and the library's own imports: one React for all; the rest is the bundler's.
      return modules[source] ?? null
    },
    load(id: string) {
      if (id === ENTRY) {
        return {
          moduleType: "js",
          code: [
            `import { createRoot } from "react-dom/client"`,
            `import { mountTemplate } from ${JSON.stringify(LIBRARY)}`,
            `import View from ${JSON.stringify(job.view)}`,
            "mountTemplate(createRoot, View)",
          ].join("\n"),
        }
      }
      if (id === NOT_LOADED) {
        return { moduleType: "js", code: `throw new Error("Not in a template")` }
      }
      const path = ownPath(id)
      if (path === null) {
        if (!found.ids.has(id) || !id.endsWith(".css")) return null
        found.sheets.set(id, readFileSync(id, "utf8"))
        return { moduleType: "js", code: "export {}" }
      }
      // Its styles go with the classes, in the one stylesheet.
      if (path.endsWith(".css")) return { moduleType: "js", code: "export {}" }
      return { moduleType: typeOf(path), code: job.files[path] ?? "" }
    },
    /** Modules load in any order: their stylesheets go in that of the imports. */
    buildEnd(this: Hook) {
      const seen = new Set<string>()
      const visit = (id: string) => {
        if (seen.has(id)) return
        seen.add(id)
        const info = this.getModuleInfo(id)
        for (const one of info?.importedIds ?? []) visit(one)
        for (const one of info?.dynamicallyImportedIds ?? []) visit(one)
        if (found.sheets.has(id)) found.order.push(id)
      }
      visit(ENTRY)
    },
  }
}

/** The script, and the text of the stylesheets of the packages it holds. */
const bundle = async (
  job: CompileJob,
): Promise<{ readonly js: string; readonly sheets: ReadonlyArray<string> }> => {
  const { rolldown } = (await import(job.modules.bundler)) as Bundler
  const found: FromPackages = { ids: new Set(), sheets: new Map(), order: [] }
  const built = await rolldown({
    input: ENTRY,
    plugins: [templatePlugin(job, found)],
    platform: "browser",
    tsconfig: false,
    logLevel: "silent",
    // The library and the SDK only define things: what the template does not use is left out. A
    // package says it of itself, in its `package.json`.
    treeshake: {
      moduleSideEffects: (id: string) =>
        found.ids.has(id) ? undefined : id === ENTRY || id === NOT_LOADED || ownPath(id) !== null,
    },
    transform: {
      jsx: { runtime: "automatic", development: false },
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    },
  })
  try {
    const { output } = await built.generate({
      format: "iife",
      minify: true,
      codeSplitting: false,
      sourcemap: false,
    })
    return {
      js: output.map((one) => (one.type === "chunk" ? (one.code ?? "") : "")).join("\n"),
      sheets: found.order.map((id) => found.sheets.get(id) ?? ""),
    }
  } finally {
    await built.close()
  }
}

const refuse = (what: string) => async () => {
  throw new Problem(`A template's stylesheet has no ${what}.`)
}

/**
 * The theme, the classes the template uses, the `sheets` of its packages as they are, then its own
 * styles. The classes are read from its sources and from `js`, the script it became: of the
 * library and the SDK, only what is in it.
 */
const styles = async (
  job: CompileJob,
  { js, sheets }: { readonly js: string; readonly sheets: ReadonlyArray<string> },
): Promise<string> => {
  const loaded = (await import(job.modules.tailwind)) as Tailwind & { readonly default?: Tailwind }
  const { compile } = loaded.default ?? loaded
  const own = Object.entries(job.files).filter(([path]) => path.endsWith(".css"))
  const theme = await compile(readFileSync(job.modules.theme, "utf8"), {
    base: "/",
    loadModule: refuse("plugin nor configuration"),
    // The theme's other imports (the flow canvas) draw nothing a template shows.
    loadStylesheet: async (id: string) => ({
      path: "/",
      base: "/",
      content: id === "tailwindcss" ? readFileSync(job.modules.tailwindCss, "utf8") : "",
    }),
  })
  const words = [
    js,
    ...Object.entries(job.files).flatMap(([path, text]) => (path.endsWith(".css") ? [] : [text])),
  ].flatMap(wordsOf)
  for (const [path, text] of own) {
    if (/@(?:import|plugin|config|source|reference)\b/i.test(text)) {
      throw new Problem(
        "A template's stylesheet imports nothing: no @import, @plugin or @config.",
        {
          file: path,
        },
      )
    }
  }
  return [theme.build(words), ...sheets, ...own.map(([, text]) => text)].join("\n")
}

interface BundlerError {
  readonly message?: string
  readonly id?: string
  readonly loc?: { readonly file?: string; readonly line?: number; readonly column?: number }
  readonly errors?: ReadonlyArray<BundlerError>
  readonly cause?: unknown
}

/** Its first sentence, without the frame drawn under it nor the ids of the template's modules. */
const sentenceOf = (message: string): string =>
  message
    .replaceAll(OWN, "")
    .replaceAll("\\0daive:template/", "")
    .replaceAll("\0", "")
    .replace(/^\[[A-Z_]+\]\s*/, "")
    .split("\n")
    .filter((line) => line.trim() !== "" && !/^\s*(?:╭|│|─|╰|\d+\s*│|·|at )/.test(line))
    .slice(0, 2)
    .join(" ")
    .slice(0, 500)

const problemsOf = (error: unknown, job: CompileJob): ReadonlyArray<CompileProblem> => {
  if (error instanceof Problem) return [{ ...error.at, message: error.message }]
  const read = error as BundlerError
  if (read.errors !== undefined && read.errors.length > 0)
    return read.errors.flatMap((one) => problemsOf(one, job))
  if (read.cause instanceof Problem) return problemsOf(read.cause, job)
  const at = read.loc?.file ?? read.id ?? ""
  // The entry alone asks for the default export of the view.
  if (at === ENTRY && read.message?.includes("MISSING_EXPORT") === true) {
    return [
      {
        file: job.view,
        line: null,
        column: null,
        message: "It has no default export: export default the component to show.",
      },
    ]
  }
  const file = at.split(OWN)[1] ?? null
  const place = file === null && /[\\/]node_modules[\\/]/.test(at) ? `${inPackage(at)}: ` : ""
  return [
    {
      file,
      line: read.loc?.line ?? null,
      column: read.loc?.column === undefined ? null : read.loc.column + 1,
      message: `${place}${sentenceOf(read.message ?? String(error))}`,
    },
  ]
}

const answerOf = async (job: CompileJob): Promise<CompileAnswer> => {
  const [js] = await Promise.allSettled([bundle(job)])
  const [css] = await Promise.allSettled([
    styles(job, js.status === "fulfilled" ? js.value : { js: "", sheets: [] }),
  ])
  if (js.status === "fulfilled" && css.status === "fulfilled") {
    return { ok: true, js: js.value.js, css: css.value }
  }
  return {
    ok: false,
    problems: [js, css].flatMap((one) =>
      one.status === "rejected" ? problemsOf(one.reason, job) : [],
    ),
  }
}

const job = JSON.parse(readFileSync(0, "utf8")) as CompileJob
const answer = await answerOf(job)
process.stdout.write(JSON.stringify(answer))
