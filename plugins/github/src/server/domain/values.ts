import { VALUE_LIMITS, type Value } from "@daive/sdk/contracts"
import type { Discussion, PullRequestChecks } from "../../shared/model.ts"

/**
 * The typed outputs of the reads, for a model or for my code (pure). A list holds at most
 * `VALUE_LIMITS.list` items.
 */

const usernameOf = (one: { readonly username: string } | null | undefined) => one?.username ?? null

/**
 * The threads, reviews and comments of a pull request, the oldest first: each by its first comment
 * (`body`, `author`, its place), the others in `replies` (`@author: body`).
 */
export const threadValuesOf = (discussions: ReadonlyArray<Discussion>): Value =>
  discussions
    .flatMap((discussion) => {
      const [first, ...replies] = discussion.notes
      if (first === undefined) return []
      return [
        {
          id: discussion.id,
          kind: discussion.kind,
          body: first.body,
          author: usernameOf(first.author),
          file: discussion.position?.path ?? null,
          line: discussion.position?.line ?? null,
          resolved: discussion.resolved,
          outdated: discussion.outdated,
          replies: replies
            .slice(0, VALUE_LIMITS.list)
            .map((note) => `@${usernameOf(note.author) ?? "unknown"}: ${note.body}`),
          url: first.url,
        },
      ]
    })
    .slice(0, VALUE_LIMITS.list)

/** The checks of its last commit, those that failed first. */
export const checkValuesOf = ({ checks }: PullRequestChecks): Value =>
  checks.slice(0, VALUE_LIMITS.list).map((check) => ({
    name: check.name,
    group: check.group,
    status: check.status,
    required: check.required,
    url: check.url,
  }))
