import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { KnowledgeMessages } from "../../messages.ts"

const SHOWN = 6

/** Names in a sentence: the first ones, then how many more there are. */
export const useNames = () => {
  const t = useT(KnowledgeMessages)
  const f = useFormatters()
  return (all: ReadonlyArray<string>): string =>
    f.list(
      all.length <= SHOWN
        ? all
        : [...all.slice(0, SHOWN), t("names.more", { count: all.length - SHOWN })],
    )
}
