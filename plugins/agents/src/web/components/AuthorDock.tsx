import { draftLabelOf, Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { type DockedPageProps, heldSessionsAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { AgentMessages } from "../../messages.ts"
import { openAuthorAtom, PLUGIN_ID } from "../data/atoms.ts"
import { draftsBeingWritten } from "../model/author.ts"

/** The kind of the author's sessions, as their origin says it. */
const AUTHOR_KIND = "author"

/** What the author docked beside the editor is tied to: a draft, or an agent of mine. */
export type AuthorSubject = { readonly draft: string } | { readonly agent: string }

/** Its sessions' origin label: what ties a conversation to what the editor shows. */
export const labelOfSubject = (subject: AuthorSubject): string =>
  "draft" in subject ? draftLabelOf(subject.draft) : subject.agent

/** The drafts Claude is in a turn in, by id: the list says so on their rows. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () => (AsyncResult.isSuccess(sessions) ? draftsBeingWritten(sessions.value) : new Set()),
    [sessions],
  )
}

/**
 * The dock of the editor: Claude beside the form, tied to the agent open there. It writes that
 * file itself while the form follows it; the other conversations about the same agent are in its
 * menu. `before`: what my first message waits for (the draft made on disk), or why it cannot go.
 */
export const useAuthorDock = (
  subject: AuthorSubject,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(AgentMessages)
  const open = useAtomSet(openAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = labelOfSubject(subject)
  const agent = "agent" in subject ? subject.agent : null
  const draft = "draft" in subject ? subject.draft : null
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({
        payload: {
          agent,
          ...(draft === null ? {} : { draft }),
          title,
          ...(fresh ? { fresh: true } : {}),
        },
      })
    },
    [open, title, agent, draft, before],
  )
  const pickable = useMemo(
    () => (session: Session) =>
      session.origin?.plugin === PLUGIN_ID &&
      session.origin.kind === AUTHOR_KIND &&
      session.origin.label === label,
    [label],
  )
  return {
    id: `${PLUGIN_ID}.editor`,
    scope: label,
    title,
    subtitle:
      "draft" in subject
        ? t("dock.subtitleDraft")
        : t("dock.subtitleAgent", { name: subject.agent }),
    start,
    pickable,
    intro: "draft" in subject ? t("dock.introDraft") : t("dock.introAgent"),
    suggestions:
      "draft" in subject
        ? [t("dock.suggestReview"), t("dock.suggestFix"), t("dock.suggestTriage")]
        : [t("dock.suggestExplain"), t("dock.suggestImprove"), t("dock.suggestCheck")],
    placeholder: t("dock.placeholder"),
    failed: AgentMessages.text("author.failed"),
    testId: "agent-author",
    forceOpen: claude,
  }
}
