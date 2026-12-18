import type { AttentionItem } from "@daive/sdk/contracts"
import type { NavBadge } from "@daive/sdk/web"
import { attentionAtom, DaiveClient } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { waitingCountOf } from "../model/desk.ts"

/** How many things wait for me now; `null` for none, or while it is unread. */
export const waitingCountAtom = Atom.make((get): number | null => {
  const view = get(attentionAtom)
  return AsyncResult.isSuccess(view) ? waitingCountOf(view.value) : null
})

/** The soonest stop of what waits for me; `null` when nothing expires, or while it is unread. */
export const nextStopAtom = Atom.make((get): number | null => {
  const view = get(attentionAtom)
  return AsyncResult.isSuccess(view) ? view.value.nextDeadline : null
})

/** The lines the desk shows now; none while it is unread. */
export const deskItemsAtom = Atom.make((get): ReadonlyArray<AttentionItem> => {
  const view = get(attentionAtom)
  return AsyncResult.isSuccess(view) ? view.value.items : []
})

/** The desk's count in the sidebar: what waits for me, never by color alone. */
export const deskBadgeAtom = Atom.make((get): NavBadge | null => {
  const count = get(waitingCountAtom)
  return count === null ? null : { count, tone: "waiting" }
})

/** "Done" on lines of the desk: dismiss, mark read or hide (`DoneAttention`). */
export const doneAttentionAtom = DaiveClient.mutation("DoneAttention")
