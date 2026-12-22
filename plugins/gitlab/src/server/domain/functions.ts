import type { Value } from "@daive/sdk/contracts"
import { type InertUpdate, inertUpdateOf } from "@daive/sdk/server"
import type { PipelineJob } from "../../shared/model.ts"
import { GITLAB_INERT } from "./inert.ts"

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

/** The statuses of a job `play_job` starts. */
export const PLAYABLE: ReadonlyArray<string> = ["manual"]

/** The statuses of a job `retry_job` runs again: one that is over. */
export const RETRYABLE: ReadonlyArray<string> = ["success", "failed", "canceled"]

/** The job `wanted` names among the jobs of a pipeline, or why none is taken. */
export type JobFound =
  | { readonly _tag: "Job"; readonly job: PipelineJob }
  | { readonly _tag: "Unknown" }
  | { readonly _tag: "Several"; readonly jobs: ReadonlyArray<PipelineJob> }
  | { readonly _tag: "WrongStatus"; readonly job: PipelineJob }

/**
 * The job `wanted` names: by its id when it is a number, else by its name, which must name one
 * job alone. With `statuses`, a job in another one is not taken.
 */
export const jobOf = (
  jobs: ReadonlyArray<PipelineJob>,
  wanted: string,
  statuses: ReadonlyArray<string> | null = null,
): JobFound => {
  const text = wanted.trim()
  const found = /^[0-9]+$/.test(text)
    ? jobs.filter((one) => one.id === Number(text))
    : jobs.filter((one) => one.name === text)
  const [job, ...more] = found
  if (job === undefined) return { _tag: "Unknown" }
  if (more.length > 0) return { _tag: "Several", jobs: found }
  return statuses === null || statuses.includes(job.status)
    ? { _tag: "Job", job }
    : { _tag: "WrongStatus", job }
}

/**
 * A description to write, against the one read: the new text as it leaves, nothing when it is the
 * same, or the line refused inside an HTML block that a line already there opens.
 */
export type DescriptionUpdate = InertUpdate

/**
 * `wanted` as it is written over `current` (`inertUpdateOf` of the SDK, with GitLab's rules). What
 * leaves mentions nobody `current` did not, and runs no quick action: GitLab reads both in the whole
 * description it is sent, not in what changed. A line already there is sent as it is only when that
 * is sure to wake nothing up; a `/` that starts it is escaped wherever it is not in closed code: one
 * still there is one GitLab did not run when it was written (`/merge` before it could merge), and
 * would run now, with my rights.
 */
export const descriptionUpdateOf = (current: string, wanted: string): DescriptionUpdate =>
  inertUpdateOf(current, wanted, GITLAB_INERT)
