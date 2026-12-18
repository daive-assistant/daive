import type { AttentionItem } from "@daive/sdk/contracts"
import type { NavBadge } from "@daive/sdk/web"
import { attentionAtom, DaiveClient, heldSessionsAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { runsAtom } from "../../runs/index.ts"
import { waitingCountOf } from "../model/desk.ts"
import type { DeskReturn } from "../model/deskReturn.ts"
import type { ThingLookup } from "../model/signals.ts"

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

/** Which run each session and each step belongs to, as far as the sessions and runs read say. */
export const thingLookupAtom = Atom.make((get): ThingLookup => {
  const sessions = get(heldSessionsAtom)
  const runs = get(runsAtom)
  const runOf = new Map(
    AsyncResult.isSuccess(sessions)
      ? sessions.value.map((session) => [session.id, session.run] as const)
      : [],
  )
  const parents = new Map(
    AsyncResult.isSuccess(runs) ? runs.value.map((run) => [run.id, run.parent] as const) : [],
  )
  return {
    runOfSession: (session) => runOf.get(session) ?? null,
    parentOf: (run) => parents.get(run) ?? null,
  }
})

/** The desk's count in the sidebar: what waits for me, never by color alone. */
export const deskBadgeAtom = Atom.make((get): NavBadge | null => {
  const count = get(waitingCountAtom)
  return count === null ? null : { count, tone: "waiting" }
})

/** "Done" on lines of the desk: dismiss, mark read or hide (`DoneAttention`). */
export const doneAttentionAtom = DaiveClient.mutation("DoneAttention")

/** "Snooze" on a line of the desk, and "Bring back" with `until: null` (`SnoozeAttention`). */
export const snoozeAttentionAtom = DaiveClient.mutation("SnoozeAttention")

/** Whether the desk is shown over the page (`Mod+.` or `g n`), from any page. */
export const deskOverlayAtom = Atom.make(false).pipe(Atom.keepAlive)

/**
 * Where the desk was when `Shift+Enter` opened a page, and that page: the pill "← Desk" shows on
 * it, and the desk takes its place back when it is shown again.
 */
export const deskReturnAtom = Atom.make<DeskReturn | null>(null).pipe(Atom.keepAlive)
