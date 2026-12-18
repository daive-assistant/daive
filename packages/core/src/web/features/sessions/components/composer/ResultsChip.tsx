import { plainLine, type Session } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Diamond } from "lucide-react"
import { nextMessageRunsOf, RunsWebMessages, sessionRunsAtom } from "../../../runs/index.ts"

/** Whether `session` will not start a turn by itself for a letter: I stopped it, or it broke. */
const holdsLetters = (session: Session) =>
  (session.stoppedAt ?? null) !== null ||
  session.status === "failed" ||
  session.status === "interrupted"

/**
 * The chip above the composer that says what goes to Claude with my next message: the ends of the
 * runs launched from the session that will not wake Claude (owed with my next message, or the
 * session stopped, failed or interrupted), counted, with their actions. One line per sender: the
 * events of 26 come under it. Nothing while none waits.
 */
export const ResultsChip = ({ session }: { readonly session: Session }) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const result = useAtomValue(sessionRunsAtom(session.id))
  const runs = AsyncResult.isSuccess(result)
    ? nextMessageRunsOf(result.value, holdsLetters(session))
    : []
  if (runs.length === 0) return null
  const labels = [...new Set(runs.map((run) => plainLine(text(run.label))))].join(", ")
  return (
    <p
      role="status"
      className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 px-2 py-1 text-small text-secondary"
    >
      <Diamond aria-hidden className="size-3.5 shrink-0 text-accent" />
      <span className="min-w-0 truncate">
        {t("card.next", { count: runs.length })}
        <span aria-hidden className="px-1 text-disabled">
          ·
        </span>
        {labels}
      </span>
    </p>
  )
}
