import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { type DraftFile, Refused } from "@daive/sdk/contracts"
import { ChildEnv, PluginContext, writeAtomically } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { TemplatesMessages } from "../../messages.ts"
import { inlineCode, inlineStyle } from "../../shared/frame.ts"
import { Compilation, Problem } from "../../shared/rpcs.ts"
import { VIEW_FILE } from "../../shared/template.ts"
import { toolchainUrlsOf } from "../domain/toolchain.ts"
import { digestOfFiles, sha256 } from "./folder.ts"
import { type ProjectPackages, projectPackages } from "./projectPackages.ts"

/** The compilations, one file each, by key: a cache, made again when it goes. */
export const COMPILED_FOLDER = "compiled"

/** How long one compilation may take, and how much its process may answer. */
const LIMITS = { time: Duration.seconds(30), answerBytes: 16 * 1024 * 1024, atOnce: 2 } as const

/** A compilation as its file holds it. */
const Kept = Schema.Struct({
  version: Schema.Literal(1),
  at: Schema.Number,
  compilation: Compilation,
})
type Kept = typeof Kept.Type
const decodeKept = Schema.decodeUnknownOption(Schema.fromJsonString(Kept))
const encodeKept = Schema.encodeSync(Schema.fromJsonString(Kept))

/** What the process answers (`runtime/job.ts`). */
const Answer = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), js: Schema.String, css: Schema.String }),
  Schema.Struct({ ok: Schema.Literal(false), problems: Schema.Array(Problem) }),
])
const decodeAnswer = Schema.decodeUnknownOption(Schema.fromJsonString(Answer))

const hashOf = (text: string): string =>
  `sha256-${Buffer.from(sha256(text), "hex").toString("base64")}`

/** A compilation kept: its key, when it was made, what it gave. */
export interface Compiled {
  readonly key: string
  readonly at: number
  readonly compilation: Compilation
}

/**
 * Compiles the code of a template: one script and one stylesheet, by a process of its own
 * (`src/runtime/compile.ts`) which reads the code as text and never runs it. What it gave is kept
 * under the digest of the code, of what compiled it and of the project's packages installed then,
 * problems included, so that the same code is compiled once, and a newer Daive or a package
 * installed since compiles it anew.
 */
export class Compiler extends Context.Service<
  Compiler,
  {
    /** `sources`: the files under `src/`. */
    readonly compile: (sources: ReadonlyArray<DraftFile>) => Effect.Effect<Compiled, Refused>
    /** What the compilation `key` gave, if it is still kept. */
    readonly kept: (key: string) => Effect.Effect<Compiled | null>
    /** The key the code of digest `digest` is compiled under now. */
    readonly keyOf: (digest: string) => Effect.Effect<string>
  }
>()("@daive/plugin-templates/Compiler") {
  static readonly layer = Layer.effect(
    Compiler,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const root = path.join(context.dataDirectory, COMPILED_FOLDER)
      const permits = yield* Semaphore.make(LIMITS.atOnce)

      const urls = toolchainUrlsOf(import.meta.url)
      const compiler = fileURLToPath(urls.compiler)
      const library = fileURLToPath(urls.library)
      /** The project's packages as they are now: it holds the folder the templates are in. */
      const packagesNow = projectPackages(path.dirname(context.authoredDirectory)).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
      )
      /** Its modules, found from this plugin, never from a template nor from the project. */
      const tools = yield* Effect.sync(() => {
        const resolve = (id: string) => createRequire(import.meta.url).resolve(id)
        const modules = {
          bundler: pathToFileURL(resolve("rolldown")).href,
          tailwind: pathToFileURL(resolve("tailwindcss")).href,
          react: resolve("react"),
          jsx: resolve("react/jsx-runtime"),
          dom: resolve("react-dom/client"),
          reactDom: resolve("react-dom"),
          library,
          theme: resolve("@daive/sdk/theme.css"),
          tailwindCss: resolve("tailwindcss/index.css"),
        }
        const textsIn = (folder: string) =>
          readdirSync(folder, { recursive: true, encoding: "utf8" })
            .toSorted()
            .filter((name) => /\.(?:tsx?|js)$/.test(name))
            .map((name) => readFileSync(join(folder, name), "utf8"))
        const digest = sha256(
          JSON.stringify([
            modules,
            readFileSync(modules.theme, "utf8"),
            textsIn(dirname(library)),
            // What the library is made of.
            textsIn(dirname(resolve("@daive/sdk/ui"))),
            textsIn(dirname(resolve("@daive/sdk/i18n"))),
            textsIn(dirname(compiler)),
          ]),
        )
        return { modules, digest }
      })
      const keyWith = (packages: ProjectPackages, digest: string) =>
        sha256(`${tools.digest}:${packages.digest}:${digest}`)
      const keyOf = Effect.fn("templates.Compiler.keyOf")(function* (digest: string) {
        return keyWith(yield* packagesNow, digest)
      })

      const fileOf = (key: string) => path.join(root, `${key}.json`)

      const kept = Effect.fn("templates.Compiler.kept")(function* (key: string) {
        if (!/^[0-9a-f]{64}$/.test(key)) return null
        const text = yield* fs
          .readFileString(fileOf(key))
          .pipe(Effect.orElseSucceed((): string | null => null))
        if (text === null) return null
        const read = decodeKept(text)
        return Option.isNone(read)
          ? null
          : { key, at: read.value.at, compilation: read.value.compilation }
      })

      const failed = (reason: string) =>
        new Refused({ message: TemplatesMessages.text("refused.compiler", { reason }) })

      /** The process, once: its answer. */
      const run = (sources: ReadonlyArray<DraftFile>, packages: ProjectPackages) =>
        Effect.scoped(
          Effect.gen(function* () {
            const job = JSON.stringify({
              files: Object.fromEntries(sources.map((one) => [one.path, one.content])),
              view: VIEW_FILE,
              packages: packages.names,
              project: packages.project,
              modules: tools.modules,
            })
            const handle = yield* spawner.spawn(
              ChildProcess.make(process.execPath, ["--max-old-space-size=1024", compiler], {
                cwd: context.dataDirectory,
                env: { ...childEnv.base },
                extendEnv: false,
                stdin: Stream.make(new TextEncoder().encode(job)),
                killSignal: "SIGKILL",
              }),
            )
            /** What the process writes, refused as soon as it is over the limit. */
            const textOf = (bytes: typeof handle.stdout) =>
              Stream.runFoldEffect(
                Stream.decodeText(bytes),
                () => "",
                (text, part) =>
                  text.length + part.length > LIMITS.answerBytes
                    ? Effect.fail(failed("it answered too much"))
                    : Effect.succeed(text + part),
              )
            const [out, err, code] = yield* Effect.all(
              [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
              { concurrency: "unbounded" },
            )
            const answer = decodeAnswer(out)
            if (Option.isNone(answer)) {
              const reason = err.trim().split("\n").slice(-3).join(" ").slice(0, 400)
              return yield* failed(reason === "" ? `exit ${code}` : reason)
            }
            return answer.value
          }),
        ).pipe(
          Effect.mapError((error) => (error instanceof Refused ? error : failed(error.message))),
          Effect.timeoutOption(LIMITS.time),
          Effect.flatMap(
            Option.match({
              onNone: () =>
                Effect.fail(failed(`it took more than ${Duration.toSeconds(LIMITS.time)} seconds`)),
              onSome: (answer) => Effect.succeed(answer),
            }),
          ),
        )

      const compile = Effect.fn("templates.Compiler.compile")(function* (
        sources: ReadonlyArray<DraftFile>,
      ) {
        const digest = digestOfFiles(sources)
        const packages = yield* packagesNow
        const key = keyWith(packages, digest)
        return yield* permits.withPermits(1)(
          Effect.gen(function* () {
            const before = yield* kept(key)
            if (before !== null) return before
            const answer = yield* run(sources, packages)
            const at = yield* Clock.currentTimeMillis
            const compilation: Compilation = answer.ok
              ? (() => {
                  const js = inlineCode(answer.js)
                  const css = inlineStyle(answer.css)
                  const code = { js, css, jsHash: hashOf(js), cssHash: hashOf(css) }
                  return { _tag: "Compiled" as const, digest, code }
                })()
              : { _tag: "Failed", digest, problems: answer.problems }
            const value: Kept = { version: 1, at, compilation }
            yield* fs.makeDirectory(root, { recursive: true }).pipe(Effect.ignore)
            yield* writeAtomically(fileOf(key), encodeKept(value)).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
              Effect.catch((error) =>
                Effect.logWarning("A compiled template could not be kept", error.message),
              ),
            )
            return { key, at, compilation }
          }),
        )
      })

      return Compiler.of({ compile, kept, keyOf })
    }),
  )
}
