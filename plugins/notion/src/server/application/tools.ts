import type { Connection } from "@daive/sdk/server"
import { SessionTools } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import type { Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"

/**
 * The three tools Claude reads Notion with (`NotionPlugin.tools`), given to every session, their
 * answers of trust `team`, marked outside when the followed thing says so:
 *
 * - `read_page`: `confirm.when` is `!shown.has(shown.find(page))`, at once and from memory. Its
 *   card shows the page's title, which Daive reads for me and Claude never learns when I say no.
 *   In a session nobody is behind (`grant.behind` `nobody`), its preview refuses, without a card
 *   nor the title. Its handler checks « shown » again, since it may have changed while the card
 *   waited. The text goes out as Notion writes it, `CUT_AT` characters at a time; one of a shown
 *   page goes to `drifts.given`, one read with a card does not, and shows nothing.
 * - `search_pages`: from the copy, shown pages only; `everywhere` asks, with its words.
 * - `list_rows`: from the copy, a followed database only.
 */

/** The most characters of a text given at once; past it, its headings and `from`. */
export const CUT_AT = 50_000

/** The most pages a search or a list gives. */
export const FOUND_AT_MOST = 50

export const registerTools = (_input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly drifts: Drifts
}): Effect.Effect<void, never, SessionTools | Scope.Scope> =>
  Effect.gen(function* () {
    yield* SessionTools
  })
