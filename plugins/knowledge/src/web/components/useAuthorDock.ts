import { draftLabelOf, Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import type { DockedPageProps } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { PLUGIN_ID } from "../../shared/index.ts"
import { openAuthorAtom } from "../data/knowledge.ts"

/** What the server calls the sessions of the ontology's author. */
const AUTHOR = "ontology"

/**
 * Claude beside the ontology: it writes the draft's file while the editor follows it, and only I
 * save the ontology. `before`: what my first message waits for (the draft made on disk), or why it
 * cannot go.
 */
export const useAuthorDock = (
  draft: string,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(KnowledgeMessages)
  const open = useAtomSet(openAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = draftLabelOf(draft)
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({ payload: { draft, title, ...(fresh ? { fresh: true } : {}) } })
    },
    [open, title, draft, before],
  )
  const pickable = useCallback(
    (session: Session) =>
      session.origin?.plugin === PLUGIN_ID &&
      session.origin.kind === AUTHOR &&
      session.origin.label === label,
    [label],
  )
  return {
    id: `${PLUGIN_ID}.ontology`,
    scope: label,
    title,
    subtitle: t("dock.subtitle"),
    start,
    pickable,
    intro: t("dock.intro"),
    suggestions: [t("dock.suggestDescribe"), t("dock.suggestTools"), t("dock.suggestLess")],
    placeholder: t("dock.placeholder"),
    failed: KnowledgeMessages.text("dock.failed"),
    testId: "ontology-author",
    forceOpen: claude,
  }
}
