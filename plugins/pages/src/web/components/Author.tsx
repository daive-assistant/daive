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
import { PagesMessages } from "../../messages.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import { openAuthorAtom } from "../data/atoms.ts"

const isAuthor = (session: Session): boolean =>
  session.origin?.plugin === PagesPlugin.id && session.origin.kind === "author"

/** The drafts Claude is in a turn in, by id. */
export const useDraftsBeingWritten = (): ReadonlySet<string> => {
  const sessions = useAtomValue(heldSessionsAtom)
  return useMemo(
    () =>
      new Set(
        (AsyncResult.isSuccess(sessions) ? sessions.value : []).flatMap((one) =>
          isAuthor(one) && isUnderWay(one.status)
            ? (draftOfLabel(one.origin?.label ?? null) ?? [])
            : [],
        ),
      ),
    [sessions],
  )
}

/**
 * Claude docked beside the draft `id`, tied to it: it writes the page, its view and its script
 * while the preview follows. `before`: what my first message waits for (what I typed, written), or
 * why it cannot go.
 */
export const useAuthorDock = (
  id: string,
  page: string | null,
  claude: boolean,
  before: () => Promise<Text | null>,
): Omit<SessionDockProps, "children" | "className"> => {
  const t = useT(PagesMessages)
  const open = useAtomSet(openAuthorAtom, { mode: "promiseExit" })
  const title = t("dock.title")
  const label = draftLabelOf(id)
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = await before()
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({ payload: { id, title, ...(fresh ? { fresh: true } : {}) } })
    },
    [open, title, id, before],
  )
  const pickable = useCallback(
    (session: Session) => isAuthor(session) && session.origin?.label === label,
    [label],
  )
  return {
    id: `${PagesPlugin.id}.draft`,
    scope: label,
    title,
    subtitle: page === null ? t("dock.subtitleNew") : t("dock.subtitlePage", { name: page }),
    start,
    pickable,
    intro: t(page === null ? "dock.introNew" : "dock.introPage"),
    suggestions:
      page === null
        ? [t("dock.suggestForm"), t("dock.suggestBoard"), t("dock.suggestTarget")]
        : [t("dock.suggestField"), t("dock.suggestResult"), t("dock.suggestExplain")],
    placeholder: t("dock.placeholder"),
    failed: PagesMessages.text("dock.failed"),
    testId: "page-author",
    forceOpen: claude,
    minMain: 480,
  }
}
