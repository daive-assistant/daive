import { VALUE_LIMITS, type Value } from "@daive/sdk/contracts"
import type { Discussion } from "../../shared/model.ts"
import type { DiffRefs } from "./review.ts"

/**
 * The typed outputs of `gitlab.read_merge_request` beside its Markdown (pure): what a workflow
 * maps field by field. A list holds at most `VALUE_LIMITS.list` items.
 */

/**
 * The threads and comments people wrote, in GitLab's order, without GitLab's own activity: each
 * by its first note (`body`, `author`, its place), the others in `replies` (`@author: body`). A
 * comment on its own is never resolved.
 */
export const threadValuesOf = (discussions: ReadonlyArray<Discussion>): Value =>
  discussions
    .filter((discussion) => discussion.kind !== "activity")
    .flatMap((discussion) => {
      const [first, ...replies] = discussion.notes
      if (first === undefined) return []
      return [
        {
          id: discussion.id,
          body: first.body,
          author: first.author?.username ?? null,
          file: discussion.position?.path ?? null,
          line: discussion.position?.line ?? null,
          resolved: discussion.resolved,
          replies: replies
            .slice(0, VALUE_LIMITS.list)
            .map((note) => `@${note.author?.username ?? "unknown"}: ${note.body}`),
          url: first.url,
        },
      ]
    })
    .slice(0, VALUE_LIMITS.list)

/** Its diff refs as a record value; `null` while GitLab has not computed its diff. */
export const diffRefsValueOf = (refs: DiffRefs | null): Value =>
  refs === null
    ? null
    : { base_sha: refs.baseSha, start_sha: refs.startSha, head_sha: refs.headSha }
