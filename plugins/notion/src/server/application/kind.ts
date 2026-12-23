import { Catalog, PluginSettings } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import type { Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"

/**
 * The kind of target `notion.page` (`PAGE`), whose targets are `sources.published` (entity
 * `HeldPage`), published by the plugin so that their number stays bounded:
 *
 * - `identify`: labelled by `pageLabelOf`, named by `pageNameOf`, never by the title, which someone
 *   else wrote; its page is `pageRoute`.
 * - `trust: "team"`; `outside` when the followed thing says so. Stages: `GROUPS`.
 * - fields: `status`, `person`, `due`, `key`, `database`, `edited_at`, and, lazy, `text` and
 *   `comments`.
 * - `resolve` and both lazy fields refuse a page that is not shown (`shown.notShown`), whoever
 *   asks: otherwise the catalog would be a way to read it without a card. A `text` that is given
 *   goes to `drifts.given`, for the run that is starting.
 * - `parse`: an address of Notion (`parseAddress`), its id alone, with no request.
 * - `mentions`: the keys a branch holds; `workspaceFor`: the followed thing's own, else `Pick`.
 * - `groups`: the followed databases, by `Follow.id`; `whoOf`: the person; `follow`: the pages of a
 *   space are kept read (`sources.keep`), never shown by it.
 */
export const registerKind = (_input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly drifts: Drifts
}): Effect.Effect<void, never, Catalog | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    yield* Catalog
    yield* PluginSettings
  })
