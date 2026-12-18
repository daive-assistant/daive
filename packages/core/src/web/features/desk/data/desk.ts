import type { NavBadge } from "@daive/sdk/web"
import { attentionAtom, DaiveClient } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { waitingCountOf } from "../model/desk.ts"

/** How many things wait for me now; `null` for none, or while it is unread. */
export const waitingCountAtom = Atom.make((get): number | null => {
  const view = get(attentionAtom)
  return AsyncResult.isSuccess(view) ? waitingCountOf(view.value) : null
})

/** The desk's count in the sidebar: what waits for me, never by color alone. */
export const deskBadgeAtom = Atom.make((get): NavBadge | null => {
  const count = get(waitingCountAtom)
  return count === null ? null : { count, tone: "waiting" }
})

/** "Done" on lines of the desk: dismiss, mark read or hide (`DoneAttention`). */
export const doneAttentionAtom = DaiveClient.mutation("DoneAttention")
