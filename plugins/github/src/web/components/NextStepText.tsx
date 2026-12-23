import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { GitHubMessages } from "../../messages.ts"
import type { NextStep } from "../model/list.ts"

/** "To review", "Ready, to merge on GitHub", "Not ready: e2e failed, 1 approval missing". */
export const NextStepText = ({ step }: { readonly step: NextStep }) => {
  const t = useT(GitHubMessages)
  const text = useText()
  const f = useFormatters()
  switch (step._tag) {
    case "Review":
      return <>{t(`next.${step.stage}`)}</>
    case "Ready":
      return <>{t("next.ready")}</>
    case "NotReady":
      return <>{t("ready.missing", { reasons: f.list(step.reasons.map(text)) })}</>
  }
}
