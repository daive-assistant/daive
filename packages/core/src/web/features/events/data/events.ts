import type { EventNameInfo } from "@daive/sdk/contracts"
import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { Draft } from "../model/draft.ts"

/** The events I write, followed live. */
export const myEventsAtom = watchAtom(DaiveClient, "WatchCustomEvents", undefined).pipe(
  Atom.keepAlive,
)

export const saveEventAtom = DaiveClient.mutation("SaveCustomEvent")
export const deleteEventAtom = DaiveClient.mutation("DeleteCustomEvent")

/** My drafts of new events, followed live. */
export const eventDraftsAtom = watchAtom(DaiveClient, "WatchCustomEventDrafts", undefined).pipe(
  Atom.keepAlive,
)

/** The draft `id` as its editor follows it: its file, or gone. */
export const eventDraftFileAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchCustomEventDraft", { id }),
)

export const createEventDraftAtom = DaiveClient.mutation("CreateCustomEventDraft")
export const writeEventDraftAtom = DaiveClient.mutation("WriteCustomEventDraft")
export const discardEventDraftAtom = DaiveClient.mutation("DiscardCustomEventDraft")
export const promoteEventDraftAtom = DaiveClient.mutation("PromoteCustomEventDraft")
export const openEventAuthorAtom = DaiveClient.mutation("OpenCustomEventAuthor")

/** What an editor holds while I am elsewhere; `null` until I change something. */
export interface EditorState {
  readonly draft: Draft
  /** The fields I touched: a new event shows the problems of those only. */
  readonly touched: ReadonlyArray<string>
  /** A save was tried: every problem shows. */
  readonly showAll: boolean
  /** Just saved: the digest the file had, until the file is read again. */
  readonly before: string | null
}

export const editorStateAtom = Atom.family((_key: string) =>
  Atom.make<EditorState | null>(null).pipe(Atom.keepAlive),
)

/** The event just saved: its page waits for it, instead of saying that there is none. */
export const savedEventAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

const NO_NAMES: ReadonlyArray<EventNameInfo> = []

/** Every name of the events Daive keeps: how many, and when last. Followed live. */
const eventNamesResultAtom = watchAtom(DaiveClient, "WatchEvents", { filter: { limit: 1 } })
export const eventNamesAtom = Atom.make((get): ReadonlyArray<EventNameInfo> => {
  const view = get(eventNamesResultAtom)
  return AsyncResult.isSuccess(view) ? view.value.names : NO_NAMES
})

/** The last times the event `name` was recorded, newest first, followed live. */
export const lastEventsAtom = Atom.family((name: string) =>
  watchAtom(DaiveClient, "WatchEvents", { filter: { names: [name], limit: 5 } }),
)
