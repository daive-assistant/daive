import { TextView } from "@daive/sdk/i18n/react"
import { toast } from "@daive/sdk/ui"
import { causeTextOf, navigate, useLaunch } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback } from "react"
import { THREAD_KIND, threadRoute } from "../../shared/index.ts"
import { openThreadAtom } from "../data/slack.ts"

/** The core's action that `Work on this` is on a thread. */
const WORK = { kind: "session", name: "new" } as const

/**
 * What I do with a thread by the link of one of its messages: open it and go to its page, or open it
 * and start a session on it, which goes on reading it once I answered. A refusal is said.
 */
export const useThreads = () => {
  const send = useAtomSet(openThreadAtom, { mode: "promiseExit" })
  const launch = useLaunch()

  /** Opens the thread, for what comes next: its id, or `null` once the refusal is said. */
  const opened = useCallback(
    async (link: string): Promise<string | null> => {
      const exit = await send({ payload: { link } })
      if (Exit.isSuccess(exit)) return exit.value
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
      return null
    },
    [send],
  )
  const show = useCallback(
    async (link: string) => {
      const id = await opened(link)
      if (id !== null) navigate(threadRoute(id))
    },
    [opened],
  )
  const work = useCallback(
    async (link: string) => {
      const id = await opened(link)
      if (id !== null) launch({ targets: [{ kind: THREAD_KIND, id }], subject: WORK })
    },
    [opened, launch],
  )
  return { opened, show, work }
}
