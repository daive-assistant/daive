import { draftLabelOf, draftOfLabel, isUnderWay, type Session } from "@daive/sdk/contracts"

/**
 * Which sessions are Claude's beside a bench, and which drafts it is in a turn in: read by the
 * pages, and by a save, which approves nothing Claude is still changing. Pure.
 */

/** How the server's Author marks its sessions: their origin's plugin and kind. */
const AUTHOR = { plugin: "workflows", kind: "author" } as const

/** Whether `session` is one of the Author's about the draft `draft`. */
export const isAuthorOf = (session: Pick<Session, "origin">, draft: string): boolean =>
  session.origin?.plugin === AUTHOR.plugin &&
  session.origin.kind === AUTHOR.kind &&
  session.origin.label === draftLabelOf(draft)

/** Whether one of the Author's sessions about the draft `draft` is in a turn. */
export const authorWriting = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
  draft: string,
): boolean => sessions.some((one) => isAuthorOf(one, draft) && isUnderWay(one.status))

/** The drafts one of the Author's sessions is in a turn in, by id: the list says so. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (one.origin?.plugin !== AUTHOR.plugin || one.origin.kind !== AUTHOR.kind) return []
      const draft = draftOfLabel(one.origin.label ?? null)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )
