import { useT } from "@daive/sdk/i18n/react"
import type { SessionGlimpseProps } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { glimpseLinesAtom } from "../data/glimpses.ts"
import { SessionsWebMessages } from "../messages.ts"
import { glimpseOf } from "../model/glimpseModel.ts"

/**
 * The last things a session did (`Host.SessionGlimpse`), as its page words them: Claude's words as
 * plain text, a call as its verb and its target, a question as `Asks me`. It reads the glimpses of
 * its session only, so a change of another session draws nothing here; with none yet it shows
 * `lastWords`, and nothing when it has neither.
 */
export const SessionGlimpse = ({ session, rows }: SessionGlimpseProps) => {
  const t = useT(SessionsWebMessages)
  const lines = useAtomValue(glimpseLinesAtom(session.id))
  const shown = glimpseOf(session, lines, rows)
  if (shown.length === 0) return null
  return (
    <ul aria-label={t("glimpseLabel")} className="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0">
      {shown.map((view) => (
        <li key={view.key} className="flex min-w-0 items-baseline gap-1.5 text-small">
          {view.kind === "said" ? (
            <span className="min-w-0 truncate text-secondary">{view.text}</span>
          ) : view.kind === "asked" ? (
            <>
              <span className="shrink-0 text-waiting">{t("verbQuestion")}</span>
              <span className="min-w-0 truncate text-secondary">{view.text}</span>
            </>
          ) : (
            <>
              <span className="shrink-0 text-tertiary">{t(view.verb)}</span>
              {view.subject === "" ? null : (
                <span className="min-w-0 truncate font-mono text-mono-sm text-secondary">
                  {view.subject}
                </span>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
