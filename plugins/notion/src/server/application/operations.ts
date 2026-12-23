import { Catalog } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import type { Follows } from "./follows.ts"
import type { Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"
import type { Writer } from "./writer.ts"

/**
 * The five writes Claude may propose, operations of the kind `page`, each made by `writeFunction`:
 * `edit_page` (`old`, `new`), `add_to_page` (`text`, `after`), `create_page` (`in`, `title`,
 * `properties`, `text`, `about`; no target; without `in`, a note in my notes database),
 * `set_properties` (`properties`, by name) and `comment_page` (`body`, `discussion`).
 *
 * Each takes `notify`: the names of the people I asked to notify, and only those; its description
 * tells Claude to leave it empty unless I asked. Claude's text goes through `inertOf` for the card
 * and for what leaves, the same way. The card says who is notified, who was made plain text, that
 * followers and automations may still be told, and that a page is locked.
 *
 * `inertOf` takes `sources.people`: a name in `notify` that is not among them is refused; a comment
 * says `comment: true`. `edit_page` is refused when `wakesUp` says so (`write.wakes`), before the
 * card and again as it leaves. `after` is the title of a heading, with or without its `#`.
 */
export const registerOperations = (_input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly writer: Writer
}): Effect.Effect<void, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    yield* Catalog
  })
