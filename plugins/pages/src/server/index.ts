import { TemplateFolders } from "@daive/plugin-templates/server"
import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { PagesPlugin } from "../shared/plugin.ts"
import { PagesRpcs } from "../shared/rpcs.ts"
import { AuthorTools, PageAuthor } from "./application/Author.ts"
import { PageCraft } from "./application/craft.ts"
import { PageDrafts, VIEW_FOLDER } from "./application/PageDrafts.ts"
import { Pages } from "./application/Pages.ts"

/** The calls of the pages: a hand over to the services. */
const Handlers = PagesRpcs.toLayer(
  Effect.gen(function* () {
    const pages = yield* Pages
    const drafts = yield* PageDrafts
    const author = yield* PageAuthor
    const templates = yield* TemplateFolders
    return PagesRpcs.of({
      WatchPages: () => pages.changes,
      ListView: ({ name }) => pages.view(name),
      ListPrefill: ({ name, target }) => pages.prefill(name, target),
      SavePage: (input) => pages.save(input),
      DeletePage: ({ name, base }) => pages.remove(name, base),
      WatchDrafts: () => drafts.changes,
      WatchDraft: ({ id }) => drafts.watch(id),
      ListDraftView: ({ id }) =>
        Effect.gen(function* () {
          const { view } = yield* drafts.read(id)
          return view !== null && !view.own && view.name !== null
            ? yield* templates.code(view.name)
            : yield* templates.preview(`${yield* drafts.folderOf(id)}/${VIEW_FOLDER}`)
        }),
      WriteDraft: ({ id, document, base }) => drafts.write(id, document, base),
      EditPage: ({ name }) => drafts.edit(name),
      SaveDraft: ({ id, name }) => drafts.save(id, name),
      DiscardDraft: ({ id }) => drafts.discard(id),
      OpenAuthor: (input) => author.open(input),
      CreateWithClaude: ({ id, words }) => author.create(id, words),
    })
  }),
)

/**
 * The server side of Pages: the files of my pages with what each names, their drafts and working
 * copies, and Claude docked beside one. It launches nothing: my gesture on a page launches its
 * script by the core's own launch, behind the scripts' own guards.
 */
export default defineServerPlugin(PagesPlugin, {
  layer: Layer.mergeAll(Handlers, AuthorTools, PageCraft).pipe(
    Layer.provide(PageAuthor.layer),
    Layer.provideMerge(PageDrafts.layer),
    Layer.provideMerge(Pages.layer),
  ),
})
