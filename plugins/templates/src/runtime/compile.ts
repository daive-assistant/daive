/**
 * The compiler of the templates, a process of its own: a job on its input, one JavaScript and one
 * CSS text on its output. It reads the template's code as text and never runs it, and reads no
 * file for it: the sources are in the job, what they import goes through `resolveImport`, and no
 * configuration is looked for (no `tsconfig.json`, no Tailwind `@config` nor `@plugin`).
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

/** The template's modules, from the job alone; the bundler finds only those of React by itself. */
const templatePlugin = (job: CompileJob) => {
  const paths = new Set(Object.keys(job.files))
  const modules: Readonly<Record<string, string>> = {
    react: job.modules.react,
    "react/jsx-runtime": job.modules.jsx,
    "react/jsx-dev-runtime": job.modules.jsx,
    "react-dom/client": job.modules.dom,
    [LIBRARY]: job.modules.library,
  }
  return {
    name: "daive-template",
    resolveId(source: string, importer: string | undefined, asked?: { readonly kind?: string }) {
      if (source === ENTRY) return ENTRY
      if (importer === ENTRY && source === job.view) return `${OWN}${job.view}`
      const from = ownPath(importer)
      if (from !== null) {
        const found = resolveImport(paths, from, source)
        if (found._tag === "Refused") {
          throw new Problem(found.message, {
            file: from,
            line: lineOf(job.files[from] ?? "", source),
          })
        }
        return found._tag === "Own" ? `${OWN}${found.path}` : modules[found.specifier]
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
      if (path === null) return null
      // Its styles go with the classes, in the one stylesheet.
      if (path.endsWith(".css")) return { moduleType: "js", code: "export {}" }
      return { moduleType: typeOf(path), code: job.files[path] ?? "" }
    },
  }
}

const bundle = async (job: CompileJob): Promise<string> => {
  const { rolldown } = (await import(job.modules.bundler)) as Bundler
  const built = await rolldown({
    input: ENTRY,
    plugins: [templatePlugin(job)],
    platform: "browser",
    tsconfig: false,
    logLevel: "silent",
    // The library and the SDK only define things: what the template does not use is left out.
    treeshake: {
      moduleSideEffects: (id: string) => id === ENTRY || id === NOT_LOADED || ownPath(id) !== null,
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
    return output.map((one) => (one.type === "chunk" ? (one.code ?? "") : "")).join("\n")
  } finally {
    await built.close()
  }
}

const refuse = (what: string) => async () => {
  throw new Problem(`A template's stylesheet has no ${what}.`)
}

/**
 * The theme, the classes the template uses, then its own styles. The classes are read from its
 * sources and from `js`, the script it became: of the library and the SDK, only what is in it.
 */
const styles = async (job: CompileJob, js: string): Promise<string> => {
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
  return [theme.build(words), ...own.map(([, text]) => text)].join("\n")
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
  return [
    {
      file,
      line: read.loc?.line ?? null,
      column: read.loc?.column === undefined ? null : read.loc.column + 1,
      message: sentenceOf(read.message ?? String(error)),
    },
  ]
}

const answerOf = async (job: CompileJob): Promise<CompileAnswer> => {
  const [js] = await Promise.allSettled([bundle(job)])
  const [css] = await Promise.allSettled([styles(job, js.status === "fulfilled" ? js.value : "")])
  if (js.status === "fulfilled" && css.status === "fulfilled") {
    return { ok: true, js: js.value, css: css.value }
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
