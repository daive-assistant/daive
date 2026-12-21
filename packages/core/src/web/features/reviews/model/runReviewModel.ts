import type { Session, Text } from "@daive/sdk/contracts"

/**
 * One review for a run: its sessions grouped by the folder they work in (two sessions of one
 * folder show the same changes), the session that gets each folder's notes, and the sending of
 * them all, each on its own. Pure.
 */

type RunSession = Pick<Session, "id" | "cwd" | "worktree" | "workspace">

/** The changes of one folder, and the sessions of the run still held that work there. */
export interface ReviewGroup<S extends RunSession = RunSession> {
  /** The checkout: the session's worktree, else its folder. */
  readonly folder: string
  /** In the run's order: the first opened first. */
  readonly sessions: ReadonlyArray<S>
  /** Who gets the notes unless I choose another: the last one the run opened. */
  readonly recipient: string
}

/** The groups of a run's review, and how many of its sessions are left out of it. */
export interface RunReviewGroups<S extends RunSession = RunSession> {
  readonly groups: ReadonlyArray<ReviewGroup<S>>
  /** No longer held, or with no folder to compare (no workspace). */
  readonly left: number
}

const folderOf = (session: RunSession): string => session.worktree?.path ?? session.cwd

/**
 * Groups `ids` (a run's sessions, in the order it opened them) by folder, among `held` (the
 * sessions Daive still holds). A session not held, or outside any workspace, cannot be reviewed:
 * it counts in `left`. The groups come in the order of their first session.
 */
export const reviewGroupsOf = <S extends RunSession>(
  ids: ReadonlyArray<string>,
  held: ReadonlyArray<S>,
): RunReviewGroups<S> => {
  const byId = new Map(held.map((session) => [session.id, session]))
  const folders = new Map<string, Array<S>>()
  let left = 0
  for (const id of new Set(ids)) {
    const session = byId.get(id)
    if (session === undefined || session.workspace === null) {
      left += 1
      continue
    }
    const folder = folderOf(session)
    const sessions = folders.get(folder)
    if (sessions === undefined) folders.set(folder, [session])
    else sessions.push(session)
  }
  const groups = [...folders].map(([folder, sessions]) => ({
    folder,
    sessions,
    recipient: sessions[sessions.length - 1]?.id ?? "",
  }))
  return { groups, left }
}

/**
 * Who gets a folder's notes: the one I chose while it is still in the group, else the default.
 */
export const recipientOf = (group: ReviewGroup, chosen: string | undefined): string =>
  chosen !== undefined && group.sessions.some((session) => session.id === chosen)
    ? chosen
    : group.recipient

/** What became of one review sent with the others. */
export interface SentReview {
  readonly session: string
  /** The refusal, or `null`: it left. */
  readonly refused: Text | null
}

/**
 * Sends each review on its own, all at once: a refusal is told for its session and stops none of
 * the others. A send that throws counts as refused with `failed`.
 */
export const sendEach = async (
  sessions: ReadonlyArray<string>,
  send: (session: string) => Promise<Text | null>,
  failed: Text,
): Promise<ReadonlyArray<SentReview>> =>
  Promise.all(
    sessions.map(async (session) => {
      try {
        return { session, refused: await send(session) }
      } catch {
        return { session, refused: failed }
      }
    }),
  )
