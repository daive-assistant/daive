import {
  DaiveClient,
  type NavBadge,
  pluginClient,
  sourceStatusAtom,
  watchAtom,
} from "@daive/sdk/web"
import { Effect } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  FOLLOWED,
  type NoteAbout,
  NotionPlugin,
  OPENED,
  type PagesPage,
} from "../../shared/index.ts"
import { isShownAt, referencesOf } from "../model/note.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const NotionClient = pluginClient(NotionPlugin)

/** Whether Notion is set up, what I follow and opened, my notes, what changed: alive across pages. */
export const notionAtom = watchAtom(NotionClient, "WatchNotion", undefined).pipe(Atom.keepAlive)

/** The navigation's badge: how many pages changed since Claude read them; nothing at zero. */
export const driftedBadgeAtom = Atom.make((get): NavBadge | null => {
  const notion = get(notionAtom)
  if (!AsyncResult.isSuccess(notion) || notion.value._tag !== "Ready") return null
  const count = notion.value.drifted.length
  return count === 0 ? null : { count, tone: "waiting" }
})

/** The key of a list: what I follow and the filter, as one text (a family compares by value). */
export const pagesKeyOf = (follow: string, filter: string): string => `${follow}\u0000${filter}`

/** The rows of a followed database that pass a filter (`pagesKeyOf`), kept while shown. */
export const pagesAtom = Atom.family((key: string) => {
  const at = key.indexOf("\u0000")
  return watchAtom(NotionClient, "WatchPages", {
    follow: key.slice(0, at),
    filter: key.slice(at + 1),
  })
})

/** The rows of no database: nothing is asked. */
export const noPagesAtom = Atom.make(AsyncResult.initial<PagesPage>())

/** A page as Daive holds it, kept current while shown. Shows nothing to Claude by itself. */
export const pageAtom = Atom.family((id: string) => watchAtom(NotionClient, "WatchPage", { id }))

/**
 * The page I just chose to open: a click on its row, a line of the palette. Its page takes it once
 * and opens it. An address alone sets nothing: a link written in a text, by Claude or by someone
 * else, leads to a page without showing it to Claude.
 */
export const chosenAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** I open a page: Claude may read it from now, for a day. My gesture alone calls it. */
export const openPageAtom = NotionClient.mutation("OpenPage")

/** Takes a page I opened back from Claude. */
export const closePageAtom = NotionClient.mutation("ClosePage")

/** What an address I pasted names. Follows nothing. */
export const lookAtom = NotionClient.mutation("LookAtAddress")

export const saveFollowAtom = NotionClient.mutation("SaveFollow")
export const removeFollowAtom = NotionClient.mutation("RemoveFollow")

/** How the reads go: of each database I follow, and of each page read one by one. */
export const followedSyncAtom = sourceStatusAtom(NotionPlugin, FOLLOWED)
export const openedSyncAtom = sourceStatusAtom(NotionPlugin, OPENED)

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** Keeps a note as I type it, sends it once, throws it away. */
export const saveNoteAtom = NotionClient.mutation("SaveNoteDraft")
export const sendNoteAtom = NotionClient.mutation("SendNote")
export const dropNoteAtom = NotionClient.mutation("DropNote")

/** I reacted to what changed in a page under a session. */
export const dismissDriftAtom = NotionClient.mutation("DismissDrift")

/** The target whose page in Daive is the route shown, whatever its kind; `null`: none. */
export const lookedAtAtom = Atom.family((route: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      for (const text of referencesOf(route)) {
        const targets = yield* client("ListParsedTargets", { text })
        const found = targets.find((one) => one.href !== null && isShownAt(one.href, route))
        if (found === undefined) continue
        const about: NoteAbout = { ...found.ref, label: found.label, url: found.url }
        return about
      }
      return null
    }),
  ),
)
