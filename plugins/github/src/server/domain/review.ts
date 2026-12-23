import type { Value } from "@daive/sdk/contracts"
import { inertOf, nameableInText, textAboutFile } from "./inert.ts"
import type { LineComment } from "./writes.ts"

/**
 * `github.post_review` (pure): what a review says, as the one block GitHub takes. The comments with a
 * line go on that line of the diff; the others, and its summary, are its body. One confirmation
 * shows it all, exactly as it leaves.
 */

/** A review to send. */
export interface ReviewPlan {
  readonly _tag: "Plan"
  readonly body: string
  readonly comments: ReadonlyArray<LineComment>
}

export type Planned =
  | ReviewPlan
  /** An item it cannot post, and why, in English for the model; nothing leaves. */
  | { readonly _tag: "Invalid"; readonly reason: string }

/** GitHub's longest text. */
const MAX_BODY = 65_536

const isObject = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const textOf = (value: Value | undefined): string => (typeof value === "string" ? value : "")

/**
 * The review of `summary` and `comments` (the operation's inputs, checked against their types). An
 * item with a `file` and a `line` goes on that line; one with a `file` alone goes in the body, the
 * file named first; one with neither, in the body. Refused before anything leaves: an item with no
 * text, a line without its file or not a line number, a file no text can name, nothing to say.
 */
export const reviewPlanOf = (summary: Value | undefined, comments: Value | undefined): Planned => {
  const body: Array<string> = []
  const lines: Array<LineComment> = []
  const said = textOf(summary).trim()
  if (said !== "") body.push(inertOf(said))
  for (const [index, item] of (Array.isArray(comments) ? comments : []).entries()) {
    const name = `Comment ${index + 1}`
    if (!isObject(item)) return { _tag: "Invalid", reason: `${name} is not an object.` }
    const text = textOf(item.body).trim()
    if (text === "") return { _tag: "Invalid", reason: `${name} has no text.` }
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
        reason: `${name}: Daive cannot name its file in a text (a backtick or a line break). Comment without a file.`,
      }
    }
    if (typeof line === "number") lines.push({ path: file, line, body: inertOf(text) })
    else body.push(file === "" ? inertOf(text) : textAboutFile(file, inertOf(text)))
  }
  const plan: ReviewPlan = { _tag: "Plan", body: body.join("\n\n"), comments: lines }
  if (plan.body === "" && lines.length === 0) {
    return { _tag: "Invalid", reason: "The review says nothing: give a summary or a comment." }
  }
  if ([plan.body, ...lines.map((one) => one.body)].some((text) => text.length > MAX_BODY)) {
    return { _tag: "Invalid", reason: "A text of the review is longer than GitHub takes." }
  }
  return plan
}

/**
 * What the confirmation shows: the body, then each comment under its place (`` `src/a.ts:12` ``),
 * separated by rules, each text as GitHub gets it.
 */
export const reviewPreviewTextOf = ({ body, comments }: ReviewPlan): string =>
  [
    ...(body === "" ? [] : [body]),
    ...comments.map(({ path, line, body }) => `\`${path}:${line}\`\n\n${body}`),
  ].join("\n\n---\n\n")
