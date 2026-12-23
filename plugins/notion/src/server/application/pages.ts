import { Refused } from "@daive/sdk/contracts"
import type { Connection } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import type { PageDetail, PagesPage, PagesQuery, PageText } from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import type { Shown } from "./shown.ts"
import type { HeldPage, Sources } from "./sources.ts"
import type { Work } from "./work.ts"

/**
 * What the pages of Daive show of the copy, my gestures on a page, and the one read of a page for
 * Claude, shown or not: who may ask for it is the tools' and the kind's to check, never this.
 *
 * `shown.open` checks nothing: `open` calls it once Notion gave the page, or the copy holds it. A
 * page that does not exist is refused with `state.notFound`, the key the web knows it by.
 */

/** A page read whole. */
export interface PageRead {
  readonly held: HeldPage
  readonly text: PageText
  /** Notion could not be reached: this is what the copy held. */
  readonly fromCopy: boolean
}

export interface Pages {
  /** `WatchPages`: what changed under a session first, then what is not done, latest edit first. */
  readonly list: (query: PagesQuery) => Stream.Stream<PagesPage, Refused>
  /** `WatchPage`: on screen for as long as it is watched. Shows nothing. */
  readonly watch: (id: string) => Stream.Stream<PageDetail, Refused>
  /**
   * `OpenPage`, my gesture: shows the page and reads it. When Notion says it does not exist, it is
   * not shown and this is refused; offline, one the copy holds opens all the same.
   */
  readonly open: (id: string) => Effect.Effect<void, Refused>
  /** `ClosePage`, my gesture. */
  readonly close: (id: string) => Effect.Effect<void>
  /** Its title and icon alone, for the card that asks me: never given to Claude. */
  readonly title: (
    id: string,
  ) => Effect.Effect<{ readonly title: string; readonly icon: string | null }, Refused>
  /**
   * The page, its text and its comments, read from Notion now. One that is shown goes through the
   * copy (and falls back on it offline); any other is read for this once, and nothing of it is
   * kept nor shown.
   */
  readonly read: (
    id: string,
    options?: { readonly transcript?: boolean },
  ) => Effect.Effect<PageRead, Refused>
}

export const makePages = (_input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
  readonly drifts: Drifts
  readonly sources: Sources
}): Effect.Effect<Pages> =>
  Effect.sync(() => {
    const refused = new Refused({ message: M.text("state.notFound") })
    return {
      list: () => Stream.fail(refused),
      watch: () => Stream.fail(refused),
      open: () => Effect.fail(refused),
      close: () => Effect.void,
      title: () => Effect.fail(refused),
      read: () => Effect.fail(refused),
    }
  })
