import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { FIXTURES_FOLDER, MARKDOWN_FILE, TEMPLATE_FILE, VIEW_FILE } from "../../shared/template.ts"
import { templateRoute } from "../domain/routes.ts"
import { MARKDOWN_REFERENCE, TEMPLATE_REFERENCE } from "./Author.ts"
import { TemplateFolders } from "./TemplateFolders.ts"
import { Templates } from "./Templates.ts"

/** My templates, given to Dave: views in React and texts in Markdown, one folder each. */
export const TemplateCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const templates = yield* Templates
    const folders = yield* TemplateFolders
    yield* (yield* Crafts).register({
      name: "template",
      description:
        "A view in React (a form the person fills in, a board, a report, an interactive screen), or a text in Markdown made from values. A view shows a page's or a workflow's data, and gives back the person's answers: a workflow launches it as an action, template:<name>, and waits for its outputs.",
      folder: templates.folder,
      files: `<name>/${TEMPLATE_FILE}, with <name>/${VIEW_FILE} for a view or <name>/${MARKDOWN_FILE} for a text, and <name>/${FIXTURES_FOLDER}/<sample>.json`,
      reference: Effect.map(
        folders.packages,
        (packages) =>
          `# A view in React\n\n${TEMPLATE_REFERENCE}${packages}\n\n# A text in Markdown\n\n${MARKDOWN_REFERENCE}`,
      ),
      list: Effect.gen(function* () {
        yield* templates.refresh
        return (yield* templates.list).map(({ name, file, issues }) => ({
          name,
          label: file?.label.trim() || name,
          ...(file === null ? {} : { description: file.description }),
          problems: problemsForModel(issues),
          route: templateRoute(name),
        }))
      }),
      check: (name) => Effect.flatMap(templates.folderOf(name), folders.check),
      remove: templates.remove,
    })
  }),
)
