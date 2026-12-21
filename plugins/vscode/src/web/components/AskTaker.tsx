import { currentQuery, heldSessionsAtom, navigate, useHost } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useMemo, useRef } from "react"
import { VsCodeMessages } from "../../messages.ts"
import type { EditorAsk } from "../../shared/index.ts"
import { asksAtom, focusedAtom } from "../data/editors.ts"
import { sessionForMention, sessionRouteOf } from "../model/asks.ts"

/** How long a mention waits for the composer of a session the page was sent to. */
const INSERT_WITHIN = 2_000
const INSERT_EVERY = 100

/**
 * Mounted once by the shell (`background`): tells the server when this page gets the focus or
 * becomes visible (`Focused`), so that what an editor asks comes here, and takes it. A mention goes
 * into the composer of the session shown, else of the folder's latest, never sent. Reads no
 * conversation. Draws nothing.
 */
export const AskTaker = () => {
  const host = useHost()
  const client = useMemo(() => crypto.randomUUID(), [])
  const focused = useAtomSet(focusedAtom)
  const ask = useAtomValue(asksAtom(client))
  const sessions = useAtomValue(heldSessionsAtom)
  const handled = useRef(new Set<string>())
  const titles = useRef(new Map<string, string>())

  useEffect(() => {
    if (!AsyncResult.isSuccess(sessions)) return
    titles.current = new Map(sessions.value.map((session) => [session.id, session.title]))
  }, [sessions])

  useEffect(() => {
    const tell = () => {
      if (document.visibilityState === "visible") focused({ payload: { client } })
    }
    window.addEventListener("focus", tell)
    document.addEventListener("visibilitychange", tell)
    if (document.hasFocus()) tell()
    return () => {
      window.removeEventListener("focus", tell)
      document.removeEventListener("visibilitychange", tell)
    }
  }, [client, focused])

  useEffect(() => {
    if (!AsyncResult.isSuccess(ask)) return
    const value: EditorAsk = ask.value
    if (handled.current.has(value.id)) return
    handled.current.add(value.id)
    switch (value._tag) {
      case "Mention": {
        const session = sessionForMention(value.sessions, host.composer.current())
        if (session === null) {
          host.toast({ title: VsCodeMessages.text("ask.noSession"), tone: "neutral" })
          return
        }
        const added = () =>
          host.toast({
            title: VsCodeMessages.text("ask.added", {
              session: titles.current.get(session) ?? session,
            }),
            tone: "success",
          })
        if (host.composer.insert(session, value.text, { focus: true })) {
          added()
          return
        }
        // Its composer is not on the page: the session's page shows it.
        navigate(sessionRouteOf(session))
        const deadline = Date.now() + INSERT_WITHIN
        const retry = () => {
          if (host.composer.insert(session, value.text, { focus: true })) return added()
          if (Date.now() < deadline) {
            setTimeout(retry, INSERT_EVERY)
            return
          }
          host.toast({ title: VsCodeMessages.text("ask.notAdded"), tone: "danger" })
        }
        setTimeout(retry, INSERT_EVERY)
        return
      }
      case "Show":
        navigate(sessionRouteOf(value.session, value.seq))
        return
      case "Back": {
        // Beside the conversation: its composer. In full screen: the session it came from.
        const shown = host.composer.current()
        if (shown !== null && host.composer.focus(shown)) return
        const from = currentQuery().get("from")
        if (from !== null) navigate(sessionRouteOf(from))
        return
      }
    }
  }, [ask, host])

  return null
}
