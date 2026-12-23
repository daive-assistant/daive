import type { Discussion } from "../../shared/model.ts"
import { isServiceAccount } from "./read.ts"

/**
 * What a read found new in the threads of a pull request, beside its states: the replies in those
 * that were already there. Ids and counts only, never a comment's words. Pure.
 */

/** Replies someone else wrote in one discussion that was already there. */
export interface Reply {
  readonly discussion: string
  /** How many comments are new in it, written by neither me nor a service account. */
  readonly count: number
  /** When the newest of them was written, and its id: what names this occurrence. */
  readonly last: string
  /** I opened the discussion or wrote in it. */
  readonly mine: boolean
}

/**
 * The replies between two reads: in `changed`, the discussions held before and different now. A
 * reply is a comment new to a thread that was there, written by someone who is neither me nor a
 * service account. A new thread is no reply.
 */
export const repliesOf = (input: {
  readonly changed: ReadonlyArray<{ readonly before: Discussion; readonly after: Discussion }>
  readonly me: string
  readonly serviceAccounts: ReadonlyArray<string>
}): ReadonlyArray<Reply> =>
  input.changed.flatMap(({ before, after }): ReadonlyArray<Reply> => {
    const held = new Set(before.notes.map((note) => note.id))
    const fresh = after.notes.filter((note) => {
      const author = note.author?.username
      return (
        !held.has(note.id) &&
        author !== undefined &&
        author !== input.me &&
        !isServiceAccount(author, input.serviceAccounts)
      )
    })
    if (fresh.length === 0) return []
    return [
      {
        discussion: after.id,
        count: fresh.length,
        last:
          fresh
            .map((note) => `${note.createdAt}:${note.id}`)
            .toSorted()
            .at(-1) ?? "",
        mine: after.notes.some((note) => note.author?.username === input.me),
      },
    ]
  })
