import type { Discussion } from "../../shared/model.ts"
import { isServiceAccount } from "./rest.ts"

/**
 * What a read found new in the discussions of a merge request, beside its states: the replies in
 * threads that were already there, and the pushes GitLab wrote down. Ids, counts and usernames
 * only, never a note's words. Pure.
 */

/** Replies someone else wrote in one discussion that was already there. */
export interface Reply {
  readonly discussion: string
  /** How many notes are new in it, written by neither me nor a service account. */
  readonly count: number
  /** The id of the newest of them: what names this occurrence. */
  readonly lastNote: number
  /** I opened the discussion or wrote in it. */
  readonly mine: boolean
}

/** Who pushed, as GitLab's own note on the merge request says. */
export type Pusher = "me" | "service" | "other"

/** A push GitLab wrote down ("added 2 commits"), by whom and how many commits. */
export interface Push {
  readonly by: Pusher
  readonly commits: number
}

export interface Activity {
  readonly replies: ReadonlyArray<Reply>
  readonly pushes: ReadonlyArray<Push>
}

export const NO_ACTIVITY: Activity = { replies: [], pushes: [] }

/**
 * GitLab's own note on a push, as it writes it in English whatever the person's language: "added
 * 1 commit", "added 3 commits" and the list below. Only its count is read.
 */
const PUSH_NOTE = /^added (\d+) commits?\b/

/**
 * The activity of a merge request between two reads of its discussions: `changed`, the discussions
 * held before and different now; `added`, those new to it.
 *
 * - A reply is a note new to a thread or a comment that was there, written by someone, neither me
 *   nor a service account; GitLab's own notes (a push that moved the line) are none. A new
 *   discussion is a new thread, never a reply.
 * - A push is a new note of GitLab's activity that says it added commits; its author is who pushed.
 */
export const activityOf = (input: {
  readonly changed: ReadonlyArray<{ readonly before: Discussion; readonly after: Discussion }>
  readonly added: ReadonlyArray<Discussion>
  readonly me: string
  readonly serviceAccounts: ReadonlyArray<string>
}): Activity => {
  const { me, serviceAccounts } = input
  const replies = input.changed.flatMap(({ before, after }): ReadonlyArray<Reply> => {
    if (after.kind === "activity") return []
    const held = new Set(before.notes.map((note) => note.id))
    const fresh = after.notes.filter((note) => {
      const author = note.author?.username
      return (
        !held.has(note.id) &&
        note.system !== true &&
        author !== undefined &&
        author !== me &&
        !isServiceAccount(author, serviceAccounts)
      )
    })
    if (fresh.length === 0) return []
    return [
      {
        discussion: after.id,
        count: fresh.length,
        lastNote: Math.max(...fresh.map((note) => note.id)),
        mine: after.notes.some((note) => note.system !== true && note.author?.username === me),
      },
    ]
  })
  const pushes = input.added
    .filter((discussion) => discussion.kind === "activity")
    .flatMap((discussion) => discussion.notes)
    .flatMap((note): ReadonlyArray<Push> => {
      const found = PUSH_NOTE.exec(note.body)
      const author = note.author?.username
      if (found === null || author === undefined) return []
      return [
        {
          by:
            author === me ? "me" : isServiceAccount(author, serviceAccounts) ? "service" : "other",
          commits: Number(found[1]),
        },
      ]
    })
  return { replies, pushes }
}
