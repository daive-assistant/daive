import type { InputSpec } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { EDITOR_FILE_HEADER, inputDeclarationsOf } from "../../shared/declarations.ts"
import { CORE_SCRIPT_MODULE, ScriptFile, scriptModuleOf } from "../../shared/script.ts"

/**
 * What Daive writes for the editors of the scripts, beside them and never in a script's folder:
 * `<scripts>/.types/`, one folder for the project, ignored by git (it holds paths of this machine).
 * There, for each script, a TypeScript project (`<name>.json`, which the script's own committed
 * `tsconfig.json` extends) and the global type of its inputs (`<name>.input.d.ts`); and for all of
 * them the global type `Daive` (`daive.d.ts`) and the JSON schema of `script.json`. VS Code then
 * completes a script as the web editor does. Daive writes them again when the inputs or the
 * catalog change; neither a script's digest nor its issues read them. Pure.
 */

/** The folder's own `.gitignore`: everything in it. */
export const GITIGNORE_FILE = ".gitignore"
export const GITIGNORE =
  "# Written by Daive for the editors: paths of this machine, never in git.\n*\n"

/** The global type `Daive`, every script's second argument. */
export const DAIVE_FILE = "daive.d.ts"

/** The JSON schema of `script.json`, which each one names (`$schema`). */
export const SCHEMA_FILE = "script.schema.json"

/** The minimal Node the web editor completes with (never on disk: VS Code reads Node's own). */
export const NODE_FILE = "node.d.ts"

/** The TypeScript project of the script `name`, in `.types`. */
export const projectFileOf = (name: string): string => `${name}.json`

/** The global type `Input` of the script `name`, in `.types`. */
export const inputFileOf = (name: string): string => `${name}.input.d.ts`

/** The input file of a script not written yet, for the web editor (never on disk). */
export const NEW_INPUT_FILE = "input.d.ts"

/** The script whose file of `.types` `file` is, or `null` for a file of all of them. */
export const scriptOfTypesFile = (file: string): string | null => {
  if (file.endsWith(".input.d.ts")) return file.slice(0, -".input.d.ts".length)
  if (file.endsWith(".json") && file !== SCHEMA_FILE) return file.slice(0, -".json".length)
  return null
}

/** `.types/daive.d.ts`: the global type `Daive`, the script's second argument. */
export const DAIVE_DECLARATIONS = `${EDITOR_FILE_HEADER}

/** What the script receives as its second argument: every function of daive:core. */
type Daive = import(${JSON.stringify(scriptModuleOf(CORE_SCRIPT_MODULE))}).Daive
`

/** What a script's TypeScript project is made from. */
export interface ProjectFacts {
  /** Each module a script imports by specifier (`daive:core`), and its file, absolute. */
  readonly paths: Readonly<Record<string, string>>
  /** The folder Node's types are in (`@types`), absolute; `null` when Daive has none. */
  readonly typeRoots: string | null
}

/**
 * `.types/<name>.json`: TypeScript as Node runs a script (erasable syntax, `import type`,
 * top-level await), each `daive:<id>` mapped to its file, Node's types, and the files of the
 * script's folder with its `Input` and `Daive`. Nothing is emitted: Node strips the types itself.
 * Its paths are read from where it is, in `.types`.
 */
export const projectOf = (name: string, facts: ProjectFacts): string => {
  const compilerOptions = {
    target: "ES2024",
    lib: ["ES2024"],
    module: "Preserve",
    moduleResolution: "bundler",
    moduleDetection: "force",
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    verbatimModuleSyntax: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    ...(facts.typeRoots === null ? {} : { types: ["node"], typeRoots: [facts.typeRoots] }),
    paths: Object.fromEntries(
      Object.entries(facts.paths)
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([specifier, file]) => [specifier, [file]]),
    ),
  }
  const include = [`../${name}/**/*.ts`, `./${inputFileOf(name)}`, `./${DAIVE_FILE}`]
  return `${JSON.stringify({ compilerOptions, include }, null, 2)}\n`
}

/** `.types/script.schema.json`: the JSON schema of `script.json` (version 1), with its `$schema`. */
export const scriptSchemaText = (): string => {
  const document = Schema.toJsonSchemaDocument(ScriptFile)
  const schema = document.schema as {
    readonly properties?: Readonly<Record<string, unknown>>
  } & Readonly<Record<string, unknown>>
  return `${JSON.stringify(
    {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      title: "script.json",
      ...schema,
      properties: { $schema: { type: "string" }, ...schema.properties },
      ...(Object.keys(document.definitions).length === 0 ? {} : { $defs: document.definitions }),
    },
    null,
    2,
  )}\n`
}

/** What the files of `.types` are made from. */
export interface TypesFacts {
  /** Each script listed now, and its inputs (none for one whose `script.json` cannot be read). */
  readonly scripts: ReadonlyArray<{
    readonly name: string
    readonly inputs: ReadonlyArray<InputSpec>
  }>
  readonly project: ProjectFacts
  /** `scriptSchemaText()`, made once. */
  readonly schema: string
}

/** Every file of `.types`, by its name there, for the scripts of `facts`. */
export const typesFilesOf = (
  facts: TypesFacts,
): ReadonlyArray<readonly [file: string, content: string]> => [
  [GITIGNORE_FILE, GITIGNORE],
  [DAIVE_FILE, DAIVE_DECLARATIONS],
  [SCHEMA_FILE, facts.schema],
  ...facts.scripts.flatMap(
    ({ name, inputs }) =>
      [
        [projectFileOf(name), projectOf(name, facts.project)],
        [inputFileOf(name), inputDeclarationsOf(inputs)],
      ] as const,
  ),
]

/**
 * A minimal Node for the web editor: what scripts use of it (`process`, `Buffer`, `console`,
 * timers, `fetch`, and the basics of `node:fs`, `node:fs/promises`, `node:path`,
 * `node:child_process`, `node:os`, `node:url`). Loose where Node is wide: it completes, it does
 * not judge.
 */
export const NODE_SHIM = `${EDITOR_FILE_HEADER}
// A minimal Node for the web editor; VS Code reads Node's own types.

declare var process: {
  readonly env: Record<string, string | undefined>
  readonly argv: ReadonlyArray<string>
  readonly platform: string
  readonly pid: number
  exitCode: number | undefined
  cwd(): string
  exit(code?: number): never
  on(event: string, listener: (...args: Array<any>) => void): unknown
  readonly stdout: { write(text: string): boolean }
  readonly stderr: { write(text: string): boolean }
}

interface Buffer extends Uint8Array {
  toString(encoding?: "utf8" | "utf-8" | "base64" | "hex" | "latin1"): string
}
declare var Buffer: {
  from(value: string | ArrayBuffer | ArrayLike<number>, encoding?: "utf8" | "utf-8" | "base64" | "hex" | "latin1"): Buffer
  alloc(size: number): Buffer
  byteLength(text: string, encoding?: string): number
  concat(list: ReadonlyArray<Uint8Array>): Buffer
  isBuffer(value: unknown): value is Buffer
}

declare var console: {
  log(...data: Array<unknown>): void
  info(...data: Array<unknown>): void
  warn(...data: Array<unknown>): void
  error(...data: Array<unknown>): void
  debug(...data: Array<unknown>): void
  table(data: unknown): void
}

declare function setTimeout(callback: (...args: Array<any>) => void, ms?: number): unknown
declare function clearTimeout(id: unknown): void
declare function setInterval(callback: (...args: Array<any>) => void, ms?: number): unknown
declare function clearInterval(id: unknown): void
declare function structuredClone<T>(value: T): T
declare function fetch(input: string | URL, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }): Promise<{ readonly ok: boolean; readonly status: number; readonly statusText: string; text(): Promise<string>; json(): Promise<any> }>
declare class URL {
  constructor(input: string, base?: string | URL)
  href: string
  origin: string
  protocol: string
  host: string
  hostname: string
  port: string
  pathname: string
  search: string
  hash: string
  readonly searchParams: { get(name: string): string | null; set(name: string, value: string): void; append(name: string, value: string): void; toString(): string }
  toString(): string
}
declare class AbortController {
  readonly signal: AbortSignal
  abort(reason?: unknown): void
}
interface AbortSignal {
  readonly aborted: boolean
}
declare class TextEncoder {
  encode(text?: string): Uint8Array
}
declare class TextDecoder {
  constructor(encoding?: string)
  decode(bytes?: Uint8Array): string
}
interface ImportMeta {
  readonly url: string
  readonly dirname: string
  readonly filename: string
}

declare module "node:fs" {
  interface Stats {
    isFile(): boolean
    isDirectory(): boolean
    readonly size: number
    readonly mtimeMs: number
  }
  export function readFileSync(path: string | URL, encoding: "utf8" | "utf-8"): string
  export function readFileSync(path: string | URL): Buffer
  export function writeFileSync(path: string | URL, data: string | Uint8Array): void
  export function appendFileSync(path: string | URL, data: string | Uint8Array): void
  export function existsSync(path: string | URL): boolean
  export function mkdirSync(path: string | URL, options?: { recursive?: boolean }): string | undefined
  export function readdirSync(path: string | URL): Array<string>
  export function statSync(path: string | URL): Stats
  export function rmSync(path: string | URL, options?: { recursive?: boolean; force?: boolean }): void
  export function renameSync(from: string | URL, to: string | URL): void
  export function copyFileSync(from: string | URL, to: string | URL): void
}

declare module "node:fs/promises" {
  import type { Stats } from "node:fs"
  export function readFile(path: string | URL, encoding: "utf8" | "utf-8"): Promise<string>
  export function readFile(path: string | URL): Promise<Buffer>
  export function writeFile(path: string | URL, data: string | Uint8Array): Promise<void>
  export function appendFile(path: string | URL, data: string | Uint8Array): Promise<void>
  export function mkdir(path: string | URL, options?: { recursive?: boolean }): Promise<string | undefined>
  export function readdir(path: string | URL): Promise<Array<string>>
  export function stat(path: string | URL): Promise<Stats>
  export function rm(path: string | URL, options?: { recursive?: boolean; force?: boolean }): Promise<void>
  export function rename(from: string | URL, to: string | URL): Promise<void>
  export function copyFile(from: string | URL, to: string | URL): Promise<void>
}

declare module "node:path" {
  export const sep: string
  export function join(...paths: Array<string>): string
  export function resolve(...paths: Array<string>): string
  export function relative(from: string, to: string): string
  export function dirname(path: string): string
  export function basename(path: string, suffix?: string): string
  export function extname(path: string): string
  export function isAbsolute(path: string): boolean
  export function normalize(path: string): string
}

declare module "node:child_process" {
  interface ExecOptions {
    cwd?: string
    env?: Record<string, string | undefined>
    encoding?: "utf8" | "utf-8"
    input?: string
    timeout?: number
    maxBuffer?: number
  }
  interface SpawnResult {
    readonly status: number | null
    readonly signal: string | null
    readonly stdout: string
    readonly stderr: string
    readonly error?: Error
  }
  export function execFileSync(file: string, args?: ReadonlyArray<string>, options?: ExecOptions): string
  export function execSync(command: string, options?: ExecOptions): string
  export function spawnSync(command: string, args?: ReadonlyArray<string>, options?: ExecOptions): SpawnResult
  export function execFile(file: string, args: ReadonlyArray<string>, options: ExecOptions, callback: (error: Error | null, stdout: string, stderr: string) => void): unknown
}

declare module "node:os" {
  export const EOL: string
  export function homedir(): string
  export function tmpdir(): string
  export function hostname(): string
  export function platform(): string
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string
  export function pathToFileURL(path: string): URL
}
`
