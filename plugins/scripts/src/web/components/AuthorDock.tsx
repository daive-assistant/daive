import { Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { heldSessionsAtom, type SessionDockProps } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ShieldAlert } from "lucide-react"
import { useCallback, useMemo } from "react"
import { ScriptMessages } from "../../messages.ts"
import { openScriptAuthorAtom, PLUGIN_ID } from "../data/scripts.ts"
import {
  type AuthorSubject,
  authorWriting,
  draftsBeingWritten,
  isAuthorOf,
  labelOfSubject,
} from "../model/author.ts"

/** Whether Claude is in a turn in what `subject` names: a save would approve what it writes. */
export const useAuthorWriting = (subject: AuthorSubject): boolean => {
  const sessions = useAtomValue(heldSessionsAtom)
  return AsyncResult.isSuccess(sessions) && authorWriting(sessions.value, labelOfSubject(subject))
}

/** The drafts Claude is in a turn in, by id: the list says so on their rows. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () => (AsyncResult.isSuccess(sessions) ? draftsBeingWritten(sessions.value) : new Set()),
    [sessions],
  )
}

/** What the dock says above the conversation: what Claude writes is approved only by me. */
const NotApproved = ({ subject }: { readonly subject: AuthorSubject }) => {
  const t = useT(ScriptMessages)
  return (
    <p className="flex items-start gap-1.5 text-caption text-secondary">
      <ShieldAlert aria-hidden className="mt-px size-3.5 shrink-0" />
      {"draft" in subject ? t("dock.notApprovedDraft") : t("dock.notApprovedScript")}
    </p>
  )
}

/**
 * Claude docked beside the editor, tied to the draft or the script it shows: it writes that folder
 * itself while the editor follows it; the other conversations about the same folder are in its
 * menu. `claude` unfolds it ("Create with Claude", `?claude=1`). `before`: what my first message
 * waits for (the draft made on disk), or why it cannot go.
 */
export const useAuthorDock = (
  subject: AuthorSubject,
  claude: boolean,
  onTurnEnded?: () => void,
  before?: () => Promise<Text | null>,
): Omit<SessionDockProps, "children" | "className"> => {
  const t = useT(ScriptMessages)
  const open = useAtomSet(openScriptAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = labelOfSubject(subject)
  const script = "script" in subject ? subject.script : null
  const draft = "draft" in subject ? subject.draft : null
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({
        payload: {
          script,
          ...(draft === null ? {} : { draft }),
          title,
          ...(fresh ? { fresh: true } : {}),
        },
      })
    },
    [open, title, script, draft, before],
  )
  const pickable = useMemo(() => (session: Session) => isAuthorOf(session, label), [label])
  return {
    id: `${PLUGIN_ID}.editor`,
    scope: label,
    title,
    subtitle:
      script === null ? t("dock.subtitleDraft") : t("dock.subtitleScript", { name: script }),
    start,
    pickable,
    intro: script === null ? t("dock.introDraft") : t("dock.introScript"),
    suggestions:
      script === null
        ? [t("dock.suggestCount"), t("dock.suggestLabel"), t("dock.suggestTell")]
        : [t("dock.suggestExplain"), t("dock.suggestWrites"), t("dock.suggestCheck")],
    placeholder: t("dock.placeholder"),
    failed: ScriptMessages.text("author.failed"),
    testId: "script-author",
    forceOpen: claude,
    context: <NotApproved subject={subject} />,
    // The editor's code and form are wide: the conversation leaves them room.
    minMain: 480,
    ...(onTurnEnded === undefined ? {} : { onTurnEnded }),
  }
}
