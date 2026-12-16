import { useT } from "@daive/sdk/i18n/react"
import { GitLabMessages } from "../../messages.ts"
import type { NextStep } from "../model/list.ts"

/** "3 threads to address", "Waiting for a reviewer": what comes next, in a sentence. */
export const NextStepText = ({ step }: { readonly step: NextStep }) => {
  const t = useT(GitLabMessages)
  switch (step.key) {
    case "next.threads":
      return <>{t("next.threads", { count: step.count })}</>
    case "next.inProgress":
      return <>{t("next.inProgress", { label: step.label })}</>
    default:
      return <>{t(step.key)}</>
  }
}
