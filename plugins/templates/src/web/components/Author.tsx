import {
  draftLabelOf,
  draftOfLabel,
  isUnderWay,
  Refused,
  type Session,
  type Text,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { heldSessionsAtom, type SessionDockProps } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { TemplatesMessages } from "../../messages.ts"
import type { Subject } from "../../shared/rpcs.ts"
import { openAuthorAtom, PLUGIN_ID } from "../data/atoms.ts"

const isAuthor = (session: Session): boolean =>
  session.origin?.plugin === PLUGIN_ID && session.origin.kind === "author"

const labelOf = (subject: Subject): string =>
  "draft" in subject ? draftLabelOf(subject.draft) : subject.template

/** What Claude is in a turn in, by the label of its author's sessions. */
const useWriting = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () =>
      new Set(
        (AsyncResult.isSuccess(sessions) ? sessions.value : []).flatMap((one) =>
          isAuthor(one) && isUnderWay(one.status) && one.origin?.label ? [one.origin.label] : [],
        ),
      ),
    [sessions],
  )
}

/** Whether Claude is in a turn in what `subject` names. */
export const useAuthorWriting = (subject: Subject): boolean => useWriting().has(labelOf(subject))

/** The drafts Claude is in a turn in, by id. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const writing = useWriting()
  return useMemo(
    () => new Set([...writing].flatMap((label) => draftOfLabel(label) ?? [])),
    [writing],
  )
}

/**
 * Claude docked beside the editor, tied to what it shows: it writes that folder while the editor
 * and the preview follow. `before`: what my first message waits for (what I typed, written), or why
 * it cannot go. `claude` unfolds it. `markdown`: it writes a text, not a view.
 */
export const useAuthorDock = (
  subject: Subject,
  claude: boolean,
  markdown: boolean,
  before: () => Promise<Text | null>,
): Omit<SessionDockProps, "children" | "className"> => {
  const t = useT(TemplatesMessages)
  const open = useAtomSet(openAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = labelOf(subject)
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = await before()
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({ payload: { subject, title, ...(fresh ? { fresh: true } : {}) } })
    },
    // `subject` is what `label` says, made anew at each render.
    [open, title, label, before],
  )
  const pickable = useCallback(
    (session: Session) => isAuthor(session) && session.origin?.label === label,
    [label],
  )
  const draft = "draft" in subject
  return {
    id: `${PLUGIN_ID}.editor`,
    scope: label,
    title,
    subtitle: draft ? t("dock.subtitleDraft") : t("dock.subtitleTemplate", { name: label }),
    start,
    pickable,
    intro: draft
      ? t(markdown ? "dock.introDraftMarkdown" : "dock.introDraft")
      : t("dock.introTemplate"),
    suggestions: markdown
      ? [
          ...(draft
            ? [t("dock.suggestList"), t("dock.suggestOptional")]
            : [t("dock.suggestTextExplain"), t("dock.suggestTextInput")]),
          t("dock.suggestTextSample"),
        ]
      : draft
        ? [t("dock.suggestTable"), t("dock.suggestInput"), t("dock.suggestSample")]
        : [t("dock.suggestExplain"), t("dock.suggestInput"), t("dock.suggestSample")],
    placeholder: t(markdown ? "dock.placeholderMarkdown" : "dock.placeholder"),
    failed: TemplatesMessages.text("dock.failed"),
    testId: "template-author",
    // The code and the preview are wide: folded to its rail until I want it.
    startFolded: true,
    forceOpen: claude,
    minMain: 480,
  }
}
