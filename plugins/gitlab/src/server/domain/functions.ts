import type { Value } from "@daive/sdk/contracts"
import type { PipelineJob } from "../../shared/model.ts"
import { inertOf, mayMention, opensHtmlBlock, withoutMention, withoutQuickAction } from "./inert.ts"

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
   * a new one, or one with an `@` (the block itself may have been in code until now). A mention in
   * it would notify.
   */
  | { readonly _tag: "InHtmlBlock"; readonly line: string }

const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r?\n/)

/**
 * `wanted` as it is written over `current`. A line already in `current` is sent as it is, but for
 * a `/` that starts it and its mentions. GitLab reads quick actions in the whole description it is
 * sent, not in what changed: a line it did not run when it was written (`/merge` before it could
 * merge) would run then, with my rights. And it notifies whoever is mentioned now and was not
 * before: a mention in code until now (indented, fenced) leaves it when the lines around it change.
 * A new or changed line is made inert (`inertOf`). A line inside an HTML block a line already
 * there opens (it lasts until a blank line), where escapes do not hold, is refused when it is new
 * or holds an `@`.
 */
export const descriptionUpdateOf = (current: string, wanted: string): DescriptionUpdate => {
  const before = linesOf(current)
  const after = linesOf(wanted)
  if (before.join("\n") === after.join("\n")) return { _tag: "Unchanged" }
  const left = new Map<string, number>()
  for (const line of before) left.set(line, (left.get(line) ?? 0) + 1)
  const sent: Array<string> = []
  const added: Array<string> = []
  let inHtml = false
  for (const line of after) {
    const kept = left.get(line) ?? 0
    const blank = line.trim() === ""
    let out: string
    if (kept > 0) {
      left.set(line, kept - 1)
      if ((inHtml || opensHtmlBlock(line)) && mayMention(line)) return { _tag: "InHtmlBlock", line }
      out = withoutMention(withoutQuickAction(line))
    } else {
      if (inHtml && !blank) return { _tag: "InHtmlBlock", line }
      out = inertOf(line)
      added.push(out)
    }
    sent.push(out)
    if (blank) inHtml = false
    else if (opensHtmlBlock(out)) inHtml = true
  }
  const removed = [...left].flatMap(([line, count]) =>
    line.trim() === "" ? [] : Array.from({ length: count }, () => line),
  )
  return { _tag: "Update", text: sent.join("\n"), added, removed }
}
