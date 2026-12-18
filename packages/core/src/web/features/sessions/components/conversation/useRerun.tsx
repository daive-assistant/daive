import {
  isUnderWay,
  type Receipt,
  type Session,
  type Text,
  worksInBackground,
} from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import { toast } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { createContext, useMemo, useRef } from "react"
import { runCommandAtom, sessionCommandFreeAtom } from "../../data/sessions.ts"
import { lastReceiptKeyOf, rerunOf, rerunWhyNot } from "../../model/receiptModel.ts"
import type { Turn } from "../../model/turnsModel.ts"
import { useLineOpen } from "./folds.tsx"

/** The check of the last answer, ready to run again in my shell. */
export interface Rerun {
  /** What it runs: the check alone, whole (`ReceiptCommand.rerun`). */
  readonly command: string
  /** Why it cannot run now; `null` when it can. */
  readonly why: Text | null
  /** The receipt of the last answer is open: `Shift+R` works. */
  readonly open: boolean
  /** Runs it, as "Run it myself" does; its output goes to Claude. Says why when it cannot. */
  readonly run: () => Promise<void>
}

/** The check of the last answer of the session whose conversation is drawn; `null`: none to run. */
export const RerunContext = createContext<Rerun | null>(null)

/**
 * The check `Shift+R` runs again for `session`: the one the last answer's flag speaks of, while
 * that answer shows its receipt. It reads only whether a command runs, never what it prints.
 */
export const useRerun = (
  session: Pick<Session, "id" | "status" | "background">,
  turns: ReadonlyArray<Turn>,
  receipts: ReadonlyArray<Receipt>,
): Rerun | null => {
  const id = session.id
  const key = lastReceiptKeyOf(turns, receipts, isUnderWay(session.status))
  const open = useLineOpen(id, key)
  const free = useAtomValue(sessionCommandFreeAtom(id))
  const run = useAtomSet(runCommandAtom, { mode: "promiseExit" })
  const last = receipts.at(-1)
  const command = key === null || last === undefined ? null : rerunOf(last)
  const working = isUnderWay(session.status) || worksInBackground(session)
  const busy = !free
  // One start at a time: a second press before the first answers does nothing.
  const starting = useRef(false)
  return useMemo(() => {
    if (command === null) return null
    const why = rerunWhyNot({ working, busy })
    return {
      command,
      why,
      open,
      run: async () => {
        if (starting.current) return
        if (why !== null) {
          toast({ tone: "warning", title: <TextView text={why} /> })
          return
        }
        starting.current = true
        const failed = failureTextOf(await run({ payload: { id, command } }))
        starting.current = false
        if (failed !== null) toast({ tone: "danger", title: <TextView text={failed} /> })
      },
    }
  }, [command, working, busy, open, run, id])
}
