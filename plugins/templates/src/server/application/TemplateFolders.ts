import { MyScripts } from "@daive/plugin-scripts/server"
import { type DraftFile, Refused, type Text } from "@daive/sdk/contracts"
import { PluginContext } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, type Stream } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import type { Compilation } from "../../shared/rpcs.ts"
import type { TemplateInfo } from "../../shared/template.ts"
import { packagesText } from "./Author.ts"
import { checkFolder, type TemplateCheck } from "./checkFolder.ts"
import {
  digestOfFiles,
  readTemplateFolder,
  type TemplateFolder,
  writeTemplateFile,
} from "./folder.ts"
import { projectPackages } from "./projectPackages.ts"
import { Templates } from "./Templates.ts"

/**
 * My templates, for the plugins that depend on Templates and show one, or make one with a thing of
 * their own (a page): what they are, their code compiled for `TemplateFrame`, and a folder written
 * beside something else, put among my templates on my save. Nothing here runs a template's code.
 */
export class TemplateFolders extends Context.Service<
  TemplateFolders,
  {
    readonly changes: Stream.Stream<ReadonlyArray<TemplateInfo>>
    /** The code of my template `name` as it is now, compiled. */
    readonly code: (name: string) => Effect.Effect<Compilation, Refused>
    /** Its files. */
    readonly files: (name: string) => Effect.Effect<ReadonlyArray<DraftFile>, Refused>
    /** The template written in `folder`, wherever it is; `base`: what `copy` gives of the same. */
    readonly read: (folder: string) => Effect.Effect<TemplateFolder & { readonly base: string }>
    readonly preview: (folder: string) => Effect.Effect<Compilation, Refused>
    /** What is wrong in it, for the author that writes it. */
    readonly check: (folder: string) => Effect.Effect<TemplateCheck, Refused>
    /** What the author of a view is told of the packages of the project. */
    readonly packages: Effect.Effect<string>
    /** Copies my template `name` in `folder`: the digest it had, the `base` of `put`. */
    readonly copy: (name: string, folder: string) => Effect.Effect<string, Refused>
    /** What saving under `name` would be refused for, if anything; `base` as `put` takes it. */
    readonly refusal: (
      name: string,
      folder: string,
      base: string | null,
    ) => Effect.Effect<Refused | null>
    /**
     * Saves what `folder` holds as my template `name`, `folder` left as it is: a new one with
     * `base: null`, else over the template read as `base`, refused when it changed since.
     */
    readonly put: (
      name: string,
      folder: string,
      base: string | null,
    ) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-templates/TemplateFolders") {
  static readonly layer = Layer.effect(
    TemplateFolders,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const templates = yield* Templates
      const scripts = yield* MyScripts
      const services = Context.make(FileSystem.FileSystem, fs).pipe(Context.add(Path.Path, path))
      const no = (message: Text) => new Refused({ message })

      const read = Effect.fn("templates.TemplateFolders.read")(function* (folder: string) {
        const found = yield* readTemplateFolder(folder, yield* templates.schemas.now).pipe(
          Effect.provideContext(services),
        )
        return { ...found, base: digestOfFiles(found.files) }
      })
      const previewOf = (folder: TemplateFolder) =>
        Effect.map(templates.preview(folder), (made) => made.compilation)

      const refusal = Effect.fn("templates.TemplateFolders.refusal")(function* (
        name: string,
        folder: string,
        base: string | null,
      ) {
        const { issues } = yield* read(folder)
        if (issues.length > 0) {
          return new Refused({ message: TemplatesMessages.text("refused.issues"), issues })
        }
        if (base === null) {
          return yield* templates.free(name).pipe(
            Effect.as(null),
            Effect.catch((refused) => Effect.succeed(refused)),
          )
        }
        const held = yield* templates.read(name).pipe(Effect.orElseSucceed(() => null))
        if (held === null) return no(TemplatesMessages.text("refused.unknown", { name }))
        if (digestOfFiles(held.files) !== base) {
          return no(TemplatesMessages.text("refused.changed", { path: `templates/${name}` }))
        }
        return (yield* templates.beingWritten(name))
          ? no(TemplatesMessages.text("refused.authorBusy"))
          : null
      })

      return TemplateFolders.of({
        changes: templates.changes,
        code: Effect.fn("templates.TemplateFolders.code")(function* (name: string) {
          return yield* previewOf(yield* templates.read(name))
        }),
        files: Effect.fn("templates.TemplateFolders.files")(function* (name: string) {
          return (yield* templates.read(name)).files
        }),
        read,
        preview: Effect.fn("templates.TemplateFolders.preview")(function* (folder: string) {
          return yield* previewOf(yield* read(folder))
        }),
        check: Effect.fn("templates.TemplateFolders.check")(function* (folder: string) {
          return yield* checkFolder(yield* read(folder), yield* scripts.list, templates.preview)
        }),
        packages: projectPackages(path.dirname(context.authoredDirectory)).pipe(
          Effect.map(({ names }) => packagesText(names)),
          Effect.provideContext(services),
        ),
        copy: Effect.fn("templates.TemplateFolders.copy")(function* (name: string, folder: string) {
          const { files } = yield* templates.read(name)
          for (const one of files) {
            yield* writeTemplateFile(folder, one.path, one.content, null).pipe(
              Effect.provideContext(services),
            )
          }
          return digestOfFiles(files)
        }),
        refusal,
        put: Effect.fn("templates.TemplateFolders.put")(function* (
          name: string,
          folder: string,
          base: string | null,
        ) {
          const refused = yield* refusal(name, folder, base)
          if (refused !== null) return yield* refused
          const { files, text } = yield* read(folder)
          const before = base === null ? [] : (yield* templates.read(name)).files
          const dir = path.join(templates.folder, name)
          const write = (at: string, content: string | null) =>
            writeTemplateFile(dir, at, content, null).pipe(Effect.provideContext(services))
          for (const one of files) {
            if (before.some((held) => held.path === one.path && held.content === one.content)) {
              continue
            }
            yield* write(one.path, one.content)
          }
          for (const one of before) {
            if (!files.some((kept) => kept.path === one.path)) yield* write(one.path, null)
          }
          yield* templates.refresh
          // Compiled as saved, when it can be, as a draft's save does.
          if (text === null) yield* templates.compile(name).pipe(Effect.ignore)
        }),
      })
    }),
  )
}
