import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { PagesPlugin } from "../../shared/plugin.ts"
import { pageRoute } from "../domain/routes.ts"
import { PAGE_DOCUMENT, PAGE_JOIN, PAGE_PARTS } from "./Author.ts"
import { Pages } from "./Pages.ts"

const { find_parts } = PagesPlugin.tools

const REFERENCE = `${PAGE_PARTS}

The file, \`<name>.json\`: ${PAGE_DOCUMENT}

"view" and "script" name a template and a script of the person: make those first (or use the ones there are, which ${find_parts.fullName} lists), then the page.

${PAGE_JOIN}`

/** My pages, given to Dave. A page approves nothing: its script asks as any of mine does. */
export const PageCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const pages = yield* Pages
    yield* (yield* Crafts).register({
      name: "page",
      description:
        "A page of the person's own in the app, in its menu or in the menu of a kind of target: a view of theirs (a template) joined to a script that gives it its data or does what its form asks.",
      folder: pages.folder,
      files: "<name>.json",
      reference: Effect.succeed(REFERENCE),
      tools: [find_parts.fullName],
      list: Effect.map(pages.now, (now) =>
        now.pages.map(({ name, document, issues }) => ({
          name,
          label: document?.title.trim() || name,
          ...(document === null ? {} : { description: document.description }),
          problems: problemsForModel(issues),
          route: pageRoute(name),
        })),
      ),
      remove: (name) =>
        Effect.flatMap(pages.get(name), (entry) => pages.remove(name, entry.digest)),
    })
  }),
)
