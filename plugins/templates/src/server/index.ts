import { MyScripts } from "@daive/plugin-scripts/server"
import { Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, type PluginContext } from "@daive/sdk/server"
import { Effect, type FileSystem, Layer, type Path } from "effect"
import { TemplatesMessages } from "../messages.ts"
import { TemplatesPlugin } from "../shared/plugin.ts"
import { type RenderContent, TemplatesRpcs } from "../shared/rpcs.ts"
import { TemplateAuthor } from "./application/Author.ts"
import { Compiler } from "./application/Compiler.ts"
import { ConversationTools } from "./application/ConversationTools.ts"
import { TemplateCraft } from "./application/craft.ts"
import { Forms } from "./application/Forms.ts"
import { packageTypes } from "./application/packageTypes.ts"
import { renderOfRun, Shown } from "./application/Shown.ts"
import { TemplateDrafts } from "./application/TemplateDrafts.ts"
import { TemplateFolders } from "./application/TemplateFolders.ts"
import { Templates } from "./application/Templates.ts"
import { registerTemplateKind } from "./application/templateKind.ts"

export { TEMPLATE_REFERENCE } from "./application/Author.ts"
export { TemplateFolders } from "./application/TemplateFolders.ts"

/** The calls of the pages: a hand over to the services. */
const Handlers = TemplatesRpcs.toLayer(
  Effect.gen(function* () {
    const templates = yield* Templates
    const drafts = yield* TemplateDrafts
    const author = yield* TemplateAuthor
    const scripts = yield* MyScripts
    const shown = yield* Shown
    const compiler = yield* Compiler
    const forms = yield* Forms
    const context = yield* Effect.context<PluginContext | FileSystem.FileSystem | Path.Path>()

    /** The render `id`, with what it showed, and how the template of now stands to it. */
    const renderOf = (id: string) =>
      Effect.gen(function* () {
        const render = yield* shown.render(id)
        const { compiled, markdown } = render
        const code =
          compiled === undefined ? null : (yield* compiler.kept(compiled.key))?.compilation
        const content: RenderContent | null =
          markdown !== undefined
            ? { _tag: "Markdown", text: markdown.text }
            : code?._tag === "Compiled"
              ? { _tag: "View", code: code.code }
              : null
        if (content === null) {
          return yield* new Refused({ message: TemplatesMessages.text("refused.render") })
        }
        const now = (yield* templates.list).find((one) => one.name === render.template)
        return {
          template: render.template,
          title: render.title,
          inputs: render.inputs,
          data: render.data,
          run: render.run,
          outputs: render.outputs ?? null,
          now:
            now === undefined
              ? ("gone" as const)
              : now.digest === (markdown ?? compiled)?.digest
                ? ("same" as const)
                : ("changed" as const),
          content,
        }
      })

    return TemplatesRpcs.of({
      WatchTemplates: () => templates.changes,
      WatchDataScripts: () => scripts.changes,
      WatchDrafts: () => drafts.changes,
      CreateDraft: (input) => drafts.create(input),
      DiscardDraft: ({ id }) => drafts.discard(id),
      WatchSource: ({ subject }) =>
        "draft" in subject ? drafts.watch(subject.draft) : templates.watch(subject.template),
      WriteFile: ({ subject, path, content, base }) =>
        "draft" in subject
          ? drafts.write(subject.draft, path, content, base)
          : templates.write(subject.template, path, content, base),
      SaveDraft: ({ id, name }) => drafts.save(id, name),
      DeleteTemplate: ({ name }) => templates.remove(name),
      ListPreview: ({ subject }) =>
        Effect.gen(function* () {
          const folder = yield* "draft" in subject
            ? drafts.read(subject.draft)
            : templates.read(subject.template)
          return (yield* templates.preview(folder)).compilation
        }),
      ListPackageTypes: ({ names }) => Effect.provide(packageTypes(names), context),
      CompileTemplate: ({ name }) => templates.compile(name),
      ListRender: ({ id }) => renderOf(id),
      ListFormRender: ({ run }) => renderOf(renderOfRun(run)),
      AnswerForm: ({ run, answer }) => forms.answer(run, answer),
      OpenAuthor: (input) => author.open(input),
      CreateWithClaude: ({ id, words, markdown }) => author.create(id, words, markdown),
    })
  }),
)

/** The `template` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerTemplateKind)

/**
 * The server side of Templates: my templates' folders and their drafts, the compiler in a process
 * of its own, what each is shown with here, the tools that show one in a conversation, the action
 * that shows one and waits for my answer (a form's outputs, or its error), and Claude
 * docked beside the editor. The plugins that depend on it show a template, and save one written
 * with a thing of theirs (`TemplateFolders`). Nothing here runs the code of a template.
 */
export default defineServerPlugin(TemplatesPlugin, {
  layer: Layer.mergeAll(
    Handlers,
    ConversationTools,
    Kind,
    TemplateCraft.pipe(Layer.provideMerge(TemplateFolders.layer)),
  ).pipe(
    Layer.provide(TemplateAuthor.layer),
    Layer.provide(TemplateDrafts.layer),
    Layer.provide(Templates.layer),
    Layer.provide(Layer.mergeAll(Compiler.layer, Shown.layer, Forms.layer)),
  ),
})
