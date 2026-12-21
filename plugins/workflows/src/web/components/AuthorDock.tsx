import { Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { heldSessionsAtom, type SessionDockProps } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { openAuthorAtom, PLUGIN_ID } from "../data/atoms.ts"
import { authorWriting, draftsBeingWritten, isAuthorOf } from "../model/author.ts"

/** Whether Claude is in a turn in the draft `draft`: it may write its file at any moment. */
export const useAuthorWriting = (draft: string): boolean => {
  const sessions = useAtomValue(heldSessionsAtom)
  return AsyncResult.isSuccess(sessions) && authorWriting(sessions.value, draft)
}

/** The drafts Claude is in a turn in, by id: the list says so on their rows. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () => (AsyncResult.isSuccess(sessions) ? draftsBeingWritten(sessions.value) : new Set()),
    [sessions],
  )
}

/**
 * Claude docked beside the bench, tied to its draft: it writes `workflow.json` itself while the
 * canvas follows it; the other conversations about the same draft are in its menu. `open`
 * unfolds it (`⌘I`, « Create with Claude »). `before`: what my first message waits for (the draft
 * made on disk), or why it cannot go.
 */
export const useAuthorDock = (
  draft: string,
  open: boolean,
  before: () => Promise<Text | null>,
): Omit<SessionDockProps, "children" | "className"> => {
  const t = useT(WorkflowsMessages)
  const openAuthor = useAtomSet(openAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = await before()
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return openAuthor({ payload: { draft, title, ...(fresh ? { fresh: true } : {}) } })
    },
    [openAuthor, title, draft, before],
  )
  const pickable = useMemo(() => (session: Session) => isAuthorOf(session, draft), [draft])
  return {
    id: `${PLUGIN_ID}.bench`,
    scope: draft,
    title,
    subtitle: t("dock.subtitle"),
    start,
    pickable,
    intro: t("dock.intro"),
    suggestions: [t("dock.suggestReview"), t("dock.suggestGreen"), t("dock.suggestNext")],
    placeholder: t("dock.placeholder"),
    failed: WorkflowsMessages.text("dock.failed"),
    testId: "workflow-author",
    forceOpen: open,
    // The canvas and the step's panel are wide: the conversation leaves them room.
    minMain: 560,
  }
}
