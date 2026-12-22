import {
  draftLabelOf,
  draftOfLabel,
  isUnderWay,
  Refused,
  type Session,
  type Text,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { type DockedPageProps, heldSessionsAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { openAuthorAtom, PLUGIN_ID } from "../data/atoms.ts"

/** Whether `session` is one of the author's. */
const isAuthor = (session: Pick<Session, "origin">): boolean =>
  session.origin?.plugin === PLUGIN_ID && session.origin.kind === "author"

/** The drafts Claude is in a turn in, by id: the list says so on their rows. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(() => {
    if (!AsyncResult.isSuccess(sessions)) return new Set()
    return new Set(
      sessions.value.flatMap((one) => {
        const draft = isAuthor(one) ? draftOfLabel(one.origin?.label ?? "") : null
        return draft !== null && isUnderWay(one.status) ? [draft] : []
      }),
    )
  }, [sessions])
}

/**
 * Claude beside the form of a new schedule: it writes the draft's file while the form follows it,
 * and only I create the schedule. `before`: what my first message waits for (the draft made on
 * disk), or why it cannot go. A schedule of mine has no author: its file is live, and nothing but
 * me changes it.
 */
export const useAuthorDock = (
  draft: string,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(ScheduleMessages)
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
    (session: Session) => isAuthor(session) && session.origin?.label === label,
    [label],
  )
  return {
    id: `${PLUGIN_ID}.editor`,
    scope: label,
    title,
    subtitle: t("dock.subtitle"),
    start,
    pickable,
    intro: t("dock.intro"),
    suggestions: [t("dock.suggestDigest"), t("dock.suggestTidy"), t("dock.suggestPick")],
    placeholder: t("dock.placeholder"),
    failed: ScheduleMessages.text("author.failed"),
    testId: "schedule-author",
    forceOpen: claude,
  }
}
