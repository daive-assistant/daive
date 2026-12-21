import type { Session } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, Button } from "@daive/sdk/ui"
import { useHost } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Wrench } from "lucide-react"
import { VsCodeMessages } from "../../messages.ts"
import { problemsAtom } from "../data/editors.ts"
import { fixTextOf, PROBLEMS_SHOWN, problemPlaceOf } from "../model/problems.ts"

/**
 * Above the composer of a session (`sessionStrips`): the errors an open window of VS Code sees on
 * the lines Claude wrote, and `Ask Claude to fix them`, which writes them in my message without
 * sending it. Nothing while there is none, or while the server has not said.
 */
export const ProblemsStrip = ({ session }: { readonly session: Session }) => {
  const t = useT(VsCodeMessages)
  const host = useHost()
  const problems = useAtomValue(problemsAtom(session.id))
  if (!AsyncResult.isSuccess(problems) || problems.value.length === 0) return null
  const all = problems.value
  const fix = () => {
    if (host.composer.insert(session.id, fixTextOf(t("problems.ask"), all), { focus: true })) {
      return
    }
    host.toast({ title: VsCodeMessages.text("ask.notAdded"), tone: "danger" })
  }
  return (
    <Banner
      tone="warning"
      actions={
        <Button size="sm" icon={Wrench} onClick={fix}>
          {t("problems.fix")}
        </Button>
      }
    >
      <p>{t("problems.count", { count: all.length })}</p>
      <ul className="mt-1 flex flex-col gap-0.5 text-small text-secondary">
        {all.slice(0, PROBLEMS_SHOWN).map((problem) => (
          <li key={`${problem.file}:${problem.line}:${problem.message}`} className="truncate">
            <span className="font-mono">{problemPlaceOf(problem)}</span> {problem.message}
          </li>
        ))}
        {all.length > PROBLEMS_SHOWN ? (
          <li>{t("problems.more", { count: all.length - PROBLEMS_SHOWN })}</li>
        ) : null}
      </ul>
    </Banner>
  )
}
