import { variableUsesOf } from "@daive/sdk/contracts"
import { catalogValueAtom, DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import type { Draft } from "../model/draft.ts"

/** The variables of the project, followed live: those that do not read included. */
export const variablesAtom = watchAtom(DaiveClient, "WatchVariables", undefined).pipe(
  Atom.keepAlive,
)

export const saveVariableAtom = DaiveClient.mutation("SaveVariable")
export const deleteVariableAtom = DaiveClient.mutation("DeleteVariable")
export const approveVariableAtom = DaiveClient.mutation("ApproveVariable")

/** The actions that use each variable, by its name; `null` while the catalog is not read. */
export const variableUsesAtom = Atom.make((get) => {
  const catalog = get(catalogValueAtom)
  return catalog === null ? null : variableUsesOf([...catalog.launchables, ...catalog.unlisted])
})

/** What an editor holds while I am elsewhere; `null` until I change something. */
export interface EditorState {
  readonly draft: Draft
  /** The fields I touched: a new variable shows the problems of those only. */
  readonly touched: ReadonlyArray<string>
  /** A save was tried: every problem shows. */
  readonly showAll: boolean
  /** Just saved: the digest the file had, until the file is read again. */
  readonly before: string | null
}

export const editorStateAtom = Atom.family((_place: string) =>
  Atom.make<EditorState | null>(null).pipe(Atom.keepAlive),
)

/** The variable just saved: its page waits for it, instead of saying that there is none. */
export const savedVariableAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)
