import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, toast } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CirclePause, Play } from "lucide-react"
import { useState } from "react"
import { resumeRunAtom, runsAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { cutByRestartOf } from "../model/queueModel.ts"

/**
 * The runs a restart of Daive cut: they keep their folders, so nothing of the queue starts there
 * until each is resumed or stopped. `Resume these 2` resumes each of them.
 */
export const CutByRestart = () => {
  const t = useT(RunsWebMessages)
  const runs = useAtomValue(runsAtom)
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const [resuming, setResuming] = useState(false)
  const cut = AsyncResult.isSuccess(runs) ? cutByRestartOf(runs.value) : []
  if (cut.length === 0) return null
  const resumeAll = async () => {
    setResuming(true)
    const exits = await Promise.all(cut.map((run) => resume({ payload: { id: run.id } })))
    setResuming(false)
    const failed = exits.map(failureTextOf).find((one) => one !== null)
    toast(
      failed === undefined || failed === null
        ? { tone: "success", title: t("cut.resumed", { n: cut.length }) }
        : { tone: "danger", title: <TextView text={failed} /> },
    )
  }
  return (
    <Banner
      tone="waiting"
      icon={CirclePause}
      actions={
        <Button size="sm" variant="secondary" icon={Play} pending={resuming} onClick={resumeAll}>
          {t("cut.resume", { n: cut.length })}
        </Button>
      }
    >
      {t("cut.title", { n: cut.length })}
    </Banner>
  )
}
