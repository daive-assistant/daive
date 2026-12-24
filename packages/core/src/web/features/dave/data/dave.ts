import { isDave, type Session } from "@daive/sdk/contracts"
import { DaiveClient, heldSessionsAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"

/** Dave's session, while Daive holds one; `null` before my first message. */
export const daveSessionAtom = Atom.make((get): Session | null => {
  const sessions = get(heldSessionsAtom)
  if (!AsyncResult.isSuccess(sessions)) return null
  return sessions.value.filter(isDave).toSorted((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
})

export const openDaveAtom = DaiveClient.mutation("OpenDave")
export const showDavePageAtom = DaiveClient.mutation("ShowDavePage")
