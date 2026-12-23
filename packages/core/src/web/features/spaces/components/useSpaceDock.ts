import {
  CORE_SOURCE,
  draftLabelOf,
  Refused,
  type Session,
  SPACE_AUTHOR_KIND,
  type Text,
} from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import type { DockedPageProps } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback, useMemo } from "react"
import { openSpaceAuthorAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"

/** Whether `session` writes a space with me. */
export const isSpaceAuthor = ({ origin }: Pick<Session, "origin">): boolean =>
  origin?.plugin === CORE_SOURCE && origin.kind === SPACE_AUTHOR_KIND

/**
 * Claude docked beside the assistant: it writes the draft `id` itself while the steps follow it.
 * `before`: what my first message waits for (the draft made on disk), or why it cannot go.
 */
export const useSpaceDock = (
  id: string,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(SpacesWebMessages)
  const open = useAtomSet(openSpaceAuthorAtom, { mode: "promiseExit" })
  const title = t("claude.title")
  const label = draftLabelOf(id)
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({ payload: { draft: id, title, ...(fresh ? { fresh: true } : {}) } })
    },
    [open, title, id, before],
  )
  const pickable = useMemo(
    () => (session: Session) => isSpaceAuthor(session) && session.origin?.label === label,
    [label],
  )
  return {
    id: "core.spaces",
    scope: label,
    title,
    subtitle: t("claude.subtitle"),
    start,
    pickable,
    intro: t("claude.intro"),
    suggestions: [t("claude.suggestProject"), t("claude.suggestMine"), t("claude.suggestView")],
    placeholder: t("claude.placeholder"),
    failed: SpacesWebMessages.text("claude.failed"),
    testId: "space-author",
    forceOpen: claude,
    startFolded: !claude,
  }
}
