import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import type { Draft } from "../model/draft.ts"

/** The schemas I write, followed live. */
export const mySchemasAtom = watchAtom(DaiveClient, "WatchSchemas", undefined).pipe(Atom.keepAlive)

export const saveSchemaAtom = DaiveClient.mutation("SaveSchema")
export const deleteSchemaAtom = DaiveClient.mutation("DeleteSchema")

/** My drafts of new schemas, followed live. */
export const schemaDraftsAtom = watchAtom(DaiveClient, "WatchSchemaDrafts", undefined).pipe(
  Atom.keepAlive,
)

/** The draft `id` as its editor follows it: its file, or gone. */
export const schemaDraftFileAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchSchemaDraft", { id }),
)

export const createSchemaDraftAtom = DaiveClient.mutation("CreateSchemaDraft")
export const writeSchemaDraftAtom = DaiveClient.mutation("WriteSchemaDraft")
export const discardSchemaDraftAtom = DaiveClient.mutation("DiscardSchemaDraft")
export const promoteSchemaDraftAtom = DaiveClient.mutation("PromoteSchemaDraft")
export const openSchemaAuthorAtom = DaiveClient.mutation("OpenSchemaAuthor")

/** What an editor holds while I am elsewhere; `null` until I change something. */
export interface EditorState {
  readonly draft: Draft
  /** The fields I touched: a new schema shows the problems of those only. */
  readonly touched: ReadonlyArray<string>
  /** A save was tried: every problem shows. */
  readonly showAll: boolean
  /** Just saved: the digest the file had, until the file is read again. */
  readonly before: string | null
}

export const editorStateAtom = Atom.family((_key: string) =>
  Atom.make<EditorState | null>(null).pipe(Atom.keepAlive),
)

/** The schema just saved: its page waits for it, instead of saying that there is none. */
export const savedSchemaAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)
