import { useT } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { DeskWebMessages } from "../messages.ts"
import { nextStopAtom, waitingCountAtom } from "./desk.ts"

/**
 * What the tab's title says of the desk: how many things wait for me, and the time Claude stops
 * next (`7 · 2:32 PM`); `null` when nothing waits. A number and a time, never a word from elsewhere.
 */
export const useTabMark = (): string | null => {
  const t = useT(DeskWebMessages)
  const count = useAtomValue(waitingCountAtom)
  const stop = useAtomValue(nextStopAtom)
  if (count === null) return null
  return stop === null ? String(count) : t("tabMark", { count, at: stop })
}
