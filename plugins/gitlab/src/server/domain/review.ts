import type { Value } from "@daive/sdk/contracts"
import { inertOf, nameableInText, textAboutFile } from "./inert.ts"

/**
 * `gitlab.post_review` (pure): which items of its `comments` leave, as what text, and where. One
 * confirmation shows them all, exactly as GitLab gets them.
 */

/** The SHAs a comment on a line of the diff is positioned against (`diff_refs`). */
export interface DiffRefs {
  readonly baseSha: string
  readonly startSha: string
  readonly headSha: string
}

/** A comment to post: the item `id` it was made of, its text as GitLab gets it, and its place. */
export interface ReviewComment {
  readonly id: string
  /** Trimmed and made inert (`inertOf`); about a file without a line, the file named first. */
  readonly text: string
  /** On this line of the file as the merge request leaves it; on the merge request when `null`. */
  readonly position: { readonly file: string; readonly line: number } | null
}

/** What a review posts: its comments in order, and how many items it skips, posted already. */
export type ReviewPlan =
  | {
      readonly _tag: "Plan"
      readonly comments: ReadonlyArray<ReviewComment>
      readonly alreadyPosted: number
    }
  /** An item it cannot post, and why, in English for the model; nothing leaves. */
  | { readonly _tag: "Invalid"; readonly reason: string }

const isObject = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const textOf = (value: Value | undefined): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : ""

/**
 * The comments of `comments` (the operation's input, checked against its type): every item without
 * a `url` yet, so that a review resumed after a failure posts only what is left. One with a `file`
 * and a `line` goes on that line of the diff; one with a `file` alone, on the merge request, the
 * file named first; one with neither, on the merge request. Refused, before anything leaves: an
 * item with no text, a line without its file or not a line number, a file no text can name.
 */
export const reviewPlanOf = (comments: Value): ReviewPlan => {
  const items = Array.isArray(comments) ? comments : []
  const planned: Array<ReviewComment> = []
  let alreadyPosted = 0
  for (const [index, item] of items.entries()) {
    if (!isObject(item)) return { _tag: "Invalid", reason: `Item ${index} is not an object.` }
    const id = textOf(item.id)
    const name = id === "" ? `Item ${index}` : `Comment ${id}`
    if (textOf(item.url).trim() !== "") {
      alreadyPosted += 1
      continue
    }
    const body = textOf(item.body).trim()
    if (body === "") return { _tag: "Invalid", reason: `${name} has no text.` }
    const file = textOf(item.file)
    const line = item.line ?? null
    if (line !== null && file === "") {
      return { _tag: "Invalid", reason: `${name} has a line but no file: give its file too.` }
    }
    if (line !== null && !(typeof line === "number" && Number.isInteger(line) && line > 0)) {
      return { _tag: "Invalid", reason: `${name}: its line is not a line number.` }
    }
    if (file !== "" && !nameableInText(file)) {
      return {
        _tag: "Invalid",
        reason: `${name}: Daive cannot name its file in a text (a backtick or a line break). Comment on the merge request without a file.`,
      }
    }
    const text = inertOf(body)
    planned.push(
      file === ""
        ? { id, text, position: null }
        : typeof line === "number"
          ? { id, text, position: { file, line } }
          : { id, text: textAboutFile(file, text), position: null },
    )
  }
  return { _tag: "Plan", comments: planned, alreadyPosted }
}

/**
 * What the confirmation shows: each comment as GitLab gets it, one on a line under its place
 * (`` `src/a.ts:12` ``), separated by rules; `null` when nothing is left to post.
 */
export const reviewPreviewTextOf = (comments: ReadonlyArray<ReviewComment>): string | null =>
  comments.length === 0
    ? null
    : comments
        .map((comment) =>
          comment.position === null
            ? comment.text
            : `\`${comment.position.file}:${comment.position.line}\`\n\n${comment.text}`,
        )
        .join("\n\n---\n\n")

/**
 * The body of `POST /projects/:id/merge_requests/:iid/discussions` for `comment`: a thread on the
 * merge request, or on its line of the diff, positioned against `refs`.
 */
export const discussionBodyOf = (comment: ReviewComment, refs: DiffRefs | null) =>
  comment.position === null || refs === null
    ? { body: comment.text }
    : {
        body: comment.text,
        position: {
          position_type: "text",
          base_sha: refs.baseSha,
          start_sha: refs.startSha,
          head_sha: refs.headSha,
          old_path: comment.position.file,
          new_path: comment.position.file,
          new_line: comment.position.line,
        },
      }
