import type { Presence } from "@daive/sdk/contracts"
import { useAtomSet } from "@effect/atom-react"
import { useEffect } from "react"
import { setPresenceAtom } from "../data/sources.ts"

/** A page says where it stands this often: the server forgets one it has not heard for 3 min. */
const PRESENCE_EVERY_MS = 60_000

/**
 * Tells the server whether this page of Daive is shown, mounted once by the shell: the data
 * sources read at their own pace while a page is shown, slower while pages are open but hidden,
 * slower still when none is. The page says it when it changes, again every minute, and that it
 * leaves when it closes.
 */
export const PresenceReporter = () => {
  const setPresence = useAtomSet(setPresenceAtom)
  useEffect(() => {
    const page = crypto.randomUUID()
    const say = (presence: Presence) => setPresence({ payload: { page, presence } })
    const sayWhere = () => say(document.visibilityState === "visible" ? "visible" : "hidden")
    const leave = () => say("away")
    sayWhere()
    const beat = window.setInterval(sayWhere, PRESENCE_EVERY_MS)
    document.addEventListener("visibilitychange", sayWhere)
    window.addEventListener("pagehide", leave)
    // Back from the browser's cache after leaving.
    window.addEventListener("pageshow", sayWhere)
    return () => {
      window.clearInterval(beat)
      document.removeEventListener("visibilitychange", sayWhere)
      window.removeEventListener("pagehide", leave)
      window.removeEventListener("pageshow", sayWhere)
      leave()
    }
  }, [setPresence])
  return null
}
