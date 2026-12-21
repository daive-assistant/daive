import { DaiveClient } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/**
 * My notes on the plan `request` of `session` waits on, placed on its blocks, and my last round on
 * an earlier plan of the session. Kept alive while the card shows: a note being written is in its
 * box, the draft on the server.
 */
export const planReviewAtom = Atom.family((key: string) => {
  const { session, request } = JSON.parse(key) as { session: string; request: string }
  return DaiveClient.query("ReadPlanReview", { session, request }).pipe(Atom.keepAlive)
})

/** The key of `planReviewAtom`. */
export const planKeyOf = (session: string, request: string): string =>
  JSON.stringify({ session, request })

export const sendPlanReviewAtom = DaiveClient.mutation("SendPlanReview")
