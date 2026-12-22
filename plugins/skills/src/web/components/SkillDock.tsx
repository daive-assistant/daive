import { draftLabelOf, Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { type DockedPageProps, heldSessionsAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { SkillsMessages } from "../../messages.ts"
import type { SkillPlace } from "../../shared/skill.ts"
import { openSkillDockAtom } from "../data/atoms.ts"
import { draftsBeingWritten } from "../model/author.ts"

/** What the author docked beside the editor is tied to: a draft on disk, or a skill I may write. */
export type DockSubject =
  | { readonly draft: string }
  | { readonly place: SkillPlace; readonly folder: string }

/** Its sessions' origin label: what ties a conversation to what the editor shows. */
export const labelOfSubject = (subject: DockSubject): string =>
  "draft" in subject ? draftLabelOf(subject.draft) : `/${subject.folder}`

/** The drafts Claude is in a turn in, by id. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () => (AsyncResult.isSuccess(sessions) ? draftsBeingWritten(sessions.value) : new Set()),
    [sessions],
  )
}

/**
 * The dock of the skill editor: Claude beside the form, tied to the skill open there,
 * which writes its folder itself while the form follows it. `before`: what my first message waits
 * for (the draft made on disk), or why it cannot go.
 */
export const useSkillDock = (
  subject: DockSubject,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(SkillsMessages)
  const open = useAtomSet(openSkillDockAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = labelOfSubject(subject)
  const draft = "draft" in subject ? subject.draft : null
  const skill =
    "draft" in subject ? null : JSON.stringify({ place: subject.place, folder: subject.folder })
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({
        payload: {
          draft,
          skill: skill === null ? null : JSON.parse(skill),
          title,
          ...(fresh ? { fresh: true } : {}),
        },
      })
    },
    [open, title, draft, skill, before],
  )
  const pickable = useMemo(
    () => (session: Session) =>
      session.origin?.plugin === "skills" &&
      session.origin.kind === "author" &&
      session.origin.label === label,
    [label],
  )
  return {
    id: "skills.editor",
    scope: "draft" in subject ? label : `${skill}`,
    title,
    subtitle:
      "draft" in subject
        ? t("dock.subtitleDraft")
        : t("dock.subtitleSkill", { folder: subject.folder }),
    start,
    pickable,
    intro: "draft" in subject ? t("dock.introDraft") : t("dock.introSkill"),
    suggestions:
      "draft" in subject
        ? [t("dock.suggestRelease"), t("dock.suggestStandup"), t("dock.suggestReview")]
        : [t("dock.suggestExplain"), t("dock.suggestSharpen"), t("dock.suggestScript")],
    placeholder: t("dock.placeholder"),
    failed: SkillsMessages.text("dock.failed"),
    testId: "skill-author",
    forceOpen: claude,
  }
}
