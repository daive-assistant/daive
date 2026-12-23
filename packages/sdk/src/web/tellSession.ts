import type { Text } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { useHost } from "./host.tsx"
import { SdkWebMessages } from "./messages.ts"
import { navigate } from "./router.tsx"

/**
 * `Tell the session`: something a session works on changed in an outside service, and I tell it. A
 * sentence goes in the session's composer, never sent: I read it, then send it.
 */

/** How long it tries to reach the composer of the session it opened. */
const INSERT_WITHIN = 3_000
const INSERT_EVERY = 100

/** What changed under a session. */
export interface ChangedUnderSession {
  /** The session told: the page opens on it when its composer cannot be reached from here. */
  readonly session: string
  /** The thing by its reference (`ENG-31`), never by a title someone else wrote. */
  readonly key: string
  /** When it was seen, epoch milliseconds. */
  readonly at: number
  /** What moved, in the plugin's own words: names and states, never the text the service holds. */
  readonly changes: ReadonlyArray<string>
}

/** How a plugin tells its sessions. */
export interface TellSessionWords {
  /** The service, by its name: `Linear`. */
  readonly service: string
  /** What the session is to read again, in one word: `issue`. */
  readonly thing: string
  /** Said once the sentence is in the composer. */
  readonly told: Text
  /** Said when the composer cannot be reached. */
  readonly notTold: Text
}

/**
 * Puts `ENG-31 changed in Linear at 14:02: description edited. Read the issue again before going
 * on.` in the composer of the session, which opens when it has to. `onTold` once it is there, and
 * only then: what changed is no longer news.
 */
export const useTellSession = ({ service, thing, told, notTold }: TellSessionWords) => {
  const t = useT(SdkWebMessages)
  const host = useHost()
  return ({ session, key, at, changes }: ChangedUnderSession, onTold: () => void): void => {
    const sentence = t("tellSession.changed", {
      key,
      service,
      thing,
      at,
      changes: changes.join(", "),
    })
    const insert = () => {
      if (!host.composer.insert(session, sentence, { focus: true })) return false
      onTold()
      host.toast({ title: told, tone: "success" })
      return true
    }
    if (insert()) return
    navigate(`/sessions/${session}`)
    const deadline = Date.now() + INSERT_WITHIN
    const retry = () => {
      if (insert()) return
      if (Date.now() < deadline) setTimeout(retry, INSERT_EVERY)
      else host.toast({ title: notTold, tone: "danger" })
    }
    setTimeout(retry, INSERT_EVERY)
  }
}
