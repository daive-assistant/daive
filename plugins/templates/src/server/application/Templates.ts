import { issueOf, isUnderWay, Refused, type Text } from "@daive/sdk/contracts"
import {
  Catalog,
  followNamedSchemas,
  type NamedSchemas,
  PluginContext,
  Sessions,
} from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { TemplatesPlugin } from "../../shared/plugin.ts"
import type { Compilation, SourceState } from "../../shared/rpcs.ts"
import { isTemplateName, type TemplateInfo, type TemplateState } from "../../shared/template.ts"
import { type Compiled, Compiler } from "./Compiler.ts"
import { readTemplateFolder, sourcesOf, type TemplateFolder, writeTemplateFile } from "./folder.ts"
import { type Pointer, Shown } from "./Shown.ts"

/** The kind of the Author's sessions, in their origin. */
export const AUTHOR_KIND = "author"

/** How often the folder is read again when the watcher misses a change, or cannot watch. */
const POLL_EVERY = "3 seconds"

const refused = (message: Text) => new Refused({ message })

/**
 * My templates, one folder each in the plugin's authored folder (`<project>/templates/<name>/`, in
 * git with the project): read at the start, on every change of the folder (an edit by hand, by
 * Claude, a `git pull`) and after each write. Where each stands on this machine is computed: its
 * code of now against the compilation it is shown with.
 */
export class Templates extends Context.Service<
  Templates,
  {
    readonly folder: string
    /** The named schemas the templates follow. */
    readonly schemas: NamedSchemas
    readonly list: Effect.Effect<ReadonlyArray<TemplateInfo>>
    readonly changes: Stream.Stream<ReadonlyArray<TemplateInfo>>
    /** The template `name` as its folder is now. */
    readonly read: (name: string) => Effect.Effect<TemplateFolder, Refused>
    readonly folderOf: (name: string) => Effect.Effect<string, Refused>
    /** Its folder, at once and on every change; `Gone` last. */
    readonly watch: (name: string) => Stream.Stream<SourceState, Refused>
    readonly write: (
      name: string,
      path: string,
      content: string | null,
      base: string | null,
    ) => Effect.Effect<void, Refused>
    /** Whether a new template may take `name`; refused with why. */
    readonly free: (name: string) => Effect.Effect<string, Refused>
    /** The code of `folder` compiled for a preview: what is shown elsewhere stays. */
    readonly preview: (folder: TemplateFolder) => Effect.Effect<Compiled, Refused>
    /** Compiles its code of now, which is what it is shown with from then on. */
    readonly compile: (name: string) => Effect.Effect<Compilation, Refused>
    /** Whether Claude is writing it now, in a conversation of its editor. */
    readonly beingWritten: (name: string) => Effect.Effect<boolean>
    readonly remove: (name: string) => Effect.Effect<void, Refused>
    readonly refresh: Effect.Effect<void>
  }
>()("@daive/plugin-templates/Templates") {
  static readonly layer = Layer.effect(
    Templates,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const compiler = yield* Compiler
      const shown = yield* Shown
      const sessions = yield* Sessions
      const root = context.authoredDirectory
      const schemas = yield* followNamedSchemas(yield* Catalog)
      const reading = yield* Semaphore.make(1)
      const services = Context.make(FileSystem.FileSystem, fs).pipe(Context.add(Path.Path, path))

      const dirOf = (name: string) => path.join(root, name)
      const isFolder = (dir: string) =>
        fs.lstat(dir).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )
      const readIn = (dir: string) =>
        Effect.flatMap(schemas.now, (known) => readTemplateFolder(dir, known)).pipe(
          Effect.provideContext(services),
        )

      const folderOf = Effect.fn("templates.Templates.folderOf")(function* (name: string) {
        if (!isTemplateName(name) || !(yield* isFolder(dirOf(name)))) {
          return yield* refused(TemplatesMessages.text("refused.unknown", { name }))
        }
        return dirOf(name)
      })
      const read = Effect.fn("templates.Templates.read")(function* (name: string) {
        return yield* readIn(yield* folderOf(name))
      })

      /** Where it stands: its issues, then its code against what it is shown with. */
      const stateOf = (folder: TemplateFolder, pointer: Pointer | undefined) =>
        Effect.gen(function* () {
          if (folder.issues.length > 0) return "problems" as const
          if (folder.text !== null) return "ready" as const
          if (pointer?.digest === folder.digest) return "compiled" as const
          const tried = yield* compiler.kept(yield* compiler.keyOf(folder.digest))
          const state: TemplateState =
            tried?.compilation._tag === "Failed"
              ? "problems"
              : pointer === undefined
                ? "never"
                : "changed"
          return state
        })

      const readAll = Effect.gen(function* () {
        const pointers = yield* shown.current
        const names = yield* fs
          .readDirectory(root)
          .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
        return yield* Effect.forEach(
          names.filter(isTemplateName).toSorted(),
          (name) =>
            Effect.gen(function* () {
              if (!(yield* isFolder(dirOf(name)))) return []
              const folder = yield* readIn(dirOf(name))
              const pointer = pointers[name]
              const info: TemplateInfo = {
                name,
                file: folder.file,
                issues: folder.issues,
                text: folder.text,
                digest: folder.digest,
                state: yield* stateOf(folder, pointer),
                compiledAt: pointer?.at ?? null,
              }
              return [info]
            }),
          { concurrency: 4 },
        ).pipe(Effect.map((found) => found.flat()))
      })

      const listed = yield* SubscriptionRef.make<ReadonlyArray<TemplateInfo>>(yield* readAll)
      const refresh = reading.withPermits(1)(
        Effect.gen(function* () {
          const next = yield* readAll
          const before = yield* SubscriptionRef.get(listed)
          if (JSON.stringify(before) !== JSON.stringify(next)) {
            yield* SubscriptionRef.set(listed, next)
          }
        }),
      )
      const ticks = (dir: string) =>
        Stream.merge(
          fs.watch(dir, { recursive: true }).pipe(
            Stream.as(undefined),
            Stream.catch(() => Stream.empty),
          ),
          Stream.tick(POLL_EVERY),
        ).pipe(Stream.debounce("60 millis"))

      // A folder that is not there yet (or goes, a branch without it) is looked for again.
      yield* Effect.gen(function* () {
        yield* refresh
        if (yield* isFolder(root)) {
          yield* ticks(root).pipe(
            Stream.mapEffect(() => Effect.andThen(refresh, isFolder(root))),
            Stream.takeWhile((there) => there),
            Stream.runDrain,
          )
        }
        yield* Effect.sleep(POLL_EVERY)
      }).pipe(Effect.forever, Effect.forkScoped)
      yield* Stream.merge(shown.changes, schemas.changes).pipe(
        Stream.runForEach(() => refresh),
        Effect.forkScoped,
      )

      const watch = (name: string): Stream.Stream<SourceState, Refused> =>
        Stream.unwrap(
          Effect.map(folderOf(name), (dir) =>
            Stream.concat(
              Stream.make(undefined),
              Stream.mergeAll(
                [
                  ticks(dir),
                  shown.changes.pipe(Stream.drop(1), Stream.as(undefined)),
                  schemas.changes.pipe(Stream.drop(1), Stream.as(undefined)),
                ],
                { concurrency: "unbounded" },
              ),
            ).pipe(
              Stream.mapEffect(() =>
                Effect.gen(function* () {
                  if (!(yield* isFolder(dir))) {
                    const gone: SourceState = { _tag: "Gone", savedAs: null }
                    return gone
                  }
                  const folder = yield* readIn(dir)
                  const pointer = (yield* shown.current)[name]
                  const source: SourceState = {
                    _tag: "Source",
                    files: folder.files,
                    issues: folder.issues,
                    digest: folder.digest,
                    compiled:
                      pointer === undefined ? null : { digest: pointer.digest, at: pointer.at },
                  }
                  return source
                }),
              ),
              Stream.takeUntil((state) => state._tag === "Gone"),
              Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
            ),
          ),
        )

      /** The code of a view compiled. A Markdown template has none: it never gets there. */
      const compiledOf = (folder: TemplateFolder) =>
        folder.text === null
          ? compiler.compile(sourcesOf(folder.files))
          : Effect.fail(refused(TemplatesMessages.text("refused.markdown")))

      const compile = Effect.fn("templates.Templates.compile")(function* (name: string) {
        const folder = yield* read(name)
        const made = yield* compiledOf(folder)
        if (made.compilation._tag === "Compiled") {
          yield* shown.set(name, {
            key: made.key,
            digest: folder.digest,
            at: yield* Clock.currentTimeMillis,
          })
        }
        yield* refresh
        return made.compilation
      })

      const preview = Effect.fn("templates.Templates.preview")(function* (folder: TemplateFolder) {
        const made = yield* compiledOf(folder)
        // What did not compile is a problem of the template: the list says so.
        yield* refresh
        return made
      })

      const free = Effect.fn("templates.Templates.free")(function* (name: string) {
        if (!isTemplateName(name)) {
          return yield* refused(TemplatesMessages.text("refused.name"))
        }
        const taken = yield* fs.exists(dirOf(name)).pipe(Effect.orElseSucceed(() => true))
        if (taken) {
          const message = TemplatesMessages.text("refused.nameTaken", { name })
          return yield* new Refused({ message, issues: [issueOf(message, "name")] })
        }
        return dirOf(name)
      })

      const beingWritten = Effect.fn("templates.Templates.beingWritten")(function* (name: string) {
        return (yield* sessions.list).some(
          (one) =>
            one.origin?.plugin === TemplatesPlugin.id &&
            one.origin.kind === AUTHOR_KIND &&
            one.origin.label === name &&
            isUnderWay(one.status),
        )
      })

      const remove = Effect.fn("templates.Templates.remove")(function* (name: string) {
        const dir = yield* folderOf(name)
        if (yield* beingWritten(name))
          return yield* refused(TemplatesMessages.text("refused.authorBusy"))
        yield* fs
          .remove(dir, { recursive: true })
          .pipe(
            Effect.mapError((error) =>
              refused(TemplatesMessages.text("refused.writeFailed", { reason: error.message })),
            ),
          )
        yield* shown.forget(name)
        yield* refresh
      })

      return Templates.of({
        folder: root,
        schemas,
        list: SubscriptionRef.get(listed),
        changes: SubscriptionRef.changes(listed),
        read,
        folderOf,
        watch,
        write: Effect.fn("templates.Templates.write")(function* (name, at, content, base) {
          const dir = yield* folderOf(name)
          yield* writeTemplateFile(dir, at, content, base).pipe(Effect.provideContext(services))
          yield* refresh
        }),
        free,
        preview,
        compile,
        beingWritten,
        remove,
        refresh,
      })
    }),
  )
}
