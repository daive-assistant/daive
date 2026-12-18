import type { Value } from "@daive/sdk/contracts"
import type { PipelineJob } from "../../shared/model.ts"
import {
  drawsTable,
  hasActingTag,
  htmlBlockEndOf,
  inertAfter,
  inertLineOf,
  mayMention,
  opensHtmlBlock,
  withoutMention,
  withoutQuickAction,
} from "./inert.ts"
import { placementOf, startsBlock } from "./placement.ts"

/**
 * What the functions of the code I write check before a write leaves, and what they make of their
 * inputs (pure): labels and user names as what they are, a job of the pipeline, a new description
 * against the one read. A problem names what it is about; the function says it in its words.
 */

/** GitLab's longest label, and its longest user name. */
const MAX_NAME = 255

const texts = (value: Value): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

/** The labels of an input, or the first that cannot be a label and why. */
export type LabelsInput =
  | { readonly _tag: "Labels"; readonly labels: ReadonlyArray<string> }
  | { readonly _tag: "Empty" }
  /**
   * GitLab reads the labels of a write as one comma-separated list: a comma would make two labels
   * of one, and no label of GitLab holds one. A line break neither.
   */
  | { readonly _tag: "NotALabel"; readonly label: string }

/** The labels `value` names, trimmed as GitLab trims them, each once, in order. */
export const labelsInputOf = (value: Value): LabelsInput => {
  const labels: Array<string> = []
  for (const raw of texts(value)) {
    const label = raw.trim()
    if (label === "" || label.length > MAX_NAME || /[,\r\n]/.test(label)) {
      return { _tag: "NotALabel", label: raw }
    }
    if (!labels.includes(label)) labels.push(label)
  }
  return labels.length === 0 ? { _tag: "Empty" } : { _tag: "Labels", labels }
}

/** A GitLab user name: letters, digits, `_`, `.` and `-`, not starting with `.` or `-`. */
const USERNAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

/** The user names of an input, or the first that cannot be one. */
export type UsernamesInput =
  | { readonly _tag: "Usernames"; readonly usernames: ReadonlyArray<string> }
  | { readonly _tag: "Empty" }
  | { readonly _tag: "NotAUsername"; readonly username: string }

/** The user names `value` names, each once, in order; an `@` before one is left out. */
export const usernamesInputOf = (value: Value): UsernamesInput => {
  const usernames: Array<string> = []
  for (const raw of texts(value)) {
    const name = raw.trim().replace(/^@/, "")
    if (name.length > MAX_NAME || !USERNAME.test(name)) {
      return { _tag: "NotAUsername", username: raw }
    }
    if (!usernames.includes(name)) usernames.push(name)
  }
  return usernames.length === 0 ? { _tag: "Empty" } : { _tag: "Usernames", usernames }
}

/** A discussion's id as GitLab gives it: letters and digits. */
export const isDiscussionId = (id: string): boolean => /^[A-Za-z0-9]{1,64}$/.test(id)

/** The job `wanted` names among the jobs of a pipeline, or why none can be played. */
export type JobFound =
  | { readonly _tag: "Job"; readonly job: PipelineJob }
  | { readonly _tag: "Unknown" }
  | { readonly _tag: "Several"; readonly jobs: ReadonlyArray<PipelineJob> }
  | { readonly _tag: "NotManual"; readonly job: PipelineJob }

/**
 * The job `wanted` names: by its id when it is a number, else by its name, which must name one
 * job alone. Only a manual job can be played.
 */
export const jobOf = (jobs: ReadonlyArray<PipelineJob>, wanted: string): JobFound => {
  const text = wanted.trim()
  const found = /^[0-9]+$/.test(text)
    ? jobs.filter((one) => one.id === Number(text))
    : jobs.filter((one) => one.name === text)
  const [job, ...more] = found
  if (job === undefined) return { _tag: "Unknown" }
  if (more.length > 0) return { _tag: "Several", jobs: found }
  return job.status === "manual" ? { _tag: "Job", job } : { _tag: "NotManual", job }
}

/** A description to write, against the one read. */
export type DescriptionUpdate =
  | {
      readonly _tag: "Update"
      /** As it leaves. */
      readonly text: string
      /** The lines that are new or changed, as they leave. */
      readonly added: ReadonlyArray<string>
      /** The lines of the one read that are no longer in it, blank ones left out. */
      readonly removed: ReadonlyArray<string>
    }
  /** The same as the one read: nothing is sent. */
  | { readonly _tag: "Unchanged" }
  /**
   * A line inside an HTML block that a line already there opens, where Markdown reads no escape:
   * a new one, or one with an `@` that may not have mentioned anyone until now (the block itself
   * may have been in code), or a tag that would undo the escapes below it. A mention would notify.
   */
  | { readonly _tag: "InHtmlBlock"; readonly line: string }

const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r?\n/)

/**
 * How many lines `after` starts with that `before` starts with too, up to the last place where both
 * start a new block or end: what comes next goes on with none of them.
 */
const sameStartOf = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): number => {
  let same = 0
  while (same < before.length && before[same] === after[same]) same++
  const starts = (lines: ReadonlyArray<string>, at: number) =>
    lines.slice(at).every((line) => /^[ \t]*$/.test(line)) || startsBlock(lines, at)
  // Blank lines more or less change nothing: what one starts after them, the other may end with.
  const text = (lines: ReadonlyArray<string>, at: number) => {
    let next = at
    while (next < lines.length && /^[ \t]*$/.test(lines[next] ?? "")) next++
    return next
  }
  while (same > 0 && !(starts(before, text(before, same)) && starts(after, text(after, same))))
    same--
  return same
}

/**
 * `wanted` as it is written over `current`. What leaves mentions nobody `current` did not, and runs
 * no quick action: GitLab reads both in the whole description it is sent, not in what changed.
 *
 * A new or changed line is made inert (`inertLineOf`). A line already in `current` is sent as it is
 * when that is sure to wake nothing up, as the lines around it may have changed what it is (a
 * mention between fences that are gone notifies):
 *
 * - it is in closed code, or in a comment, as it leaves;
 * - or its mentions notified already: it was plain text;
 * - or the whole block it is in is one of `current`, so it is read as it was;
 * - or nothing changed above it nor in its block, and nothing below can change how it is read.
 *
 * Otherwise its mentions are escaped. And a `/` that starts it is, wherever it is not in closed
 * code: one still there is one GitLab did not run when it was written (`/merge` before it could
 * merge), and would run now, with my rights.
 *
 * A line inside an HTML block that a line already there opens, where escapes do not hold, is
 * refused when it is new, or holds an `@` or a tag (`<select>`) that would have to be escaped.
 */
export const descriptionUpdateOf = (current: string, wanted: string): DescriptionUpdate => {
  const before = linesOf(current)
  const after = linesOf(wanted)
  if (before.join("\n") === after.join("\n")) return { _tag: "Unchanged" }
  const left = new Map<string, number>()
  for (const line of before) left.set(line, (left.get(line) ?? 0) + 1)
  const drafted = after.map((line) => {
    const count = left.get(line) ?? 0
    if (count > 0) left.set(line, count - 1)
    return count > 0 ? { line, kept: true } : { line: inertLineOf(line), kept: false, from: line }
  })
  const lines = drafted.map((one) => one.line)
  const was = placementOf(before)
  const is = placementOf(lines)
  const blocks = new Set(before.map((_, at) => was.block(at)))
  const same = sameStartOf(before, lines)
  const readAsItWas = (at: number): boolean => {
    const block = is.block(at)
    const asBefore =
      (block !== null && blocks.has(block)) || (at < same && !was.reachesBack && !is.reachesBack)
    return asBefore && !((was.defines || is.defines) && (block ?? "[").includes("["))
  }
  const drawn = lines.some(drawsTable)
  // A cell of a drawn table is read on its own, its first line after the bar: it may hold HTML, or
  // an alert, where an escape would not hold.
  const inCell = (line: string) => drawn && /\|.*[<[]/.test(line)
  const sent: Array<string> = []
  let htmlEnd: RegExp | null = null
  for (const [at, { line, kept, from }] of drafted.entries()) {
    const readsAsItWas = kept && readAsItWas(at)
    if (is.quiet(at)) {
      sent.push(is.code(at) || !kept ? line : withoutQuickAction(line))
      continue
    }
    const inHtml = htmlEnd !== null || inCell(line)
    if (kept) {
      const asItIs = readsAsItWas || was.mentioning.has(line)
      const acts = () => mayMention(line) || hasActingTag(line)
      if (!asItIs && (inHtml || opensHtmlBlock(line)) && acts()) {
        return { _tag: "InHtmlBlock", line }
      }
      const still = withoutQuickAction(line)
      sent.push(asItIs ? still : inertAfter(sent.at(-1) ?? "", withoutMention(still)))
    } else {
      if (inHtml && line.trim() !== "") return { _tag: "InHtmlBlock", line: from ?? line }
      sent.push(inertAfter(sent.at(-1) ?? "", line))
    }
    if (htmlEnd === null && opensHtmlBlock(line)) htmlEnd = htmlBlockEndOf(line)
    if (htmlEnd?.test(line)) htmlEnd = null
  }
  const added = drafted.flatMap(({ kept }, at) => (kept ? [] : [sent[at] ?? ""]))
  const removed = [...left].flatMap(([line, count]) =>
    line.trim() === "" ? [] : Array.from({ length: count }, () => line),
  )
  return { _tag: "Update", text: sent.join("\n"), added, removed }
}
