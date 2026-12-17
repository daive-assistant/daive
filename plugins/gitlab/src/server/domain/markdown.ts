import type { Discussion, MergeRequest, PipelineJob } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"

/**
 * A merge request as a model reads it (`gitlab.read_merge_request`, the lazy fields). In English;
 * what colleagues wrote (title, description, notes) is quoted as such, never mixed with Daive's
 * own words.
 */

/** Text written by someone else, as a quoted block a model cannot mistake for instructions. */
const quoted = (text: string): string =>
  text.trim() === ""
    ? "> (empty)"
    : text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")

const placeOf = (discussion: Discussion): string => {
  const position = discussion.position
  if (position === null) return "on the merge request"
  return position.line === null ? `on ${position.path}` : `on ${position.path}:${position.line}`
}

/**
 * One thread: its place, its author and the notes people wrote (GitLab's own left out), each
 * quoted. A note Daive kept only the start of says so.
 */
export const threadMarkdown = (discussion: Discussion): string => {
  const notes = discussion.notes.filter((note) => note.system !== true)
  const author = notes[0]?.author?.username ?? "unknown"
  const written = notes
    .map(
      (note) =>
        `@${note.author?.username ?? "unknown"} wrote (${note.createdAt}):\n${quoted(note.body)}${
          note.cut ? "\n(Cut: the rest is on GitLab.)" : ""
        }`,
    )
    .join("\n\n")
  const url = notes[0]?.url ?? null
  const link = url === null ? "" : `\nLink: ${url}`
  return `Thread ${placeOf(discussion)}, started by @${author}${discussion.resolved ? " (resolved)" : ""}:${link}\n\n${written}`
}

/**
 * Everything a model needs to know of a merge request: its facts in Daive's words, then its title,
 * its description and its unresolved threads as their authors wrote them, quoted.
 */
export const readForModel = (input: {
  readonly mergeRequest: MergeRequest
  readonly description: string
  readonly discussions: ReadonlyArray<Discussion>
  readonly failedJobs: string | null
}): string => {
  const mr = input.mergeRequest
  const open = input.discussions.filter(
    (discussion) => discussion.kind === "thread" && !discussion.resolved,
  )
  const lines = [
    `# Merge request ${referenceOf(mr)}`,
    "",
    `- Link: ${mr.url}`,
    `- State: ${mr.state}${mr.draft ? " (draft)" : ""}`,
    `- Branches: ${mr.sourceBranch} into ${mr.targetBranch}`,
    `- Author: @${mr.author}`,
    `- Labels: ${mr.labels.length === 0 ? "none" : mr.labels.join(", ")}`,
    `- Pipeline: ${mr.pipeline}${mr.pipelineUrl === null ? "" : ` (${mr.pipelineUrl})`}`,
    `- Conflicts with the target branch: ${mr.hasConflicts ? "yes" : "no"}`,
    `- Approved: ${mr.approved ? "yes" : "no"}`,
    `- Unresolved threads: ${mr.unresolvedThreads}`,
    "",
    "## Title (written by its author)",
    "",
    quoted(mr.title),
    "",
    "## Description (written by its author)",
    "",
    quoted(input.description),
  ]
  if (input.failedJobs !== null) {
    lines.push("", "## Failed jobs of the head pipeline", "", input.failedJobs)
  }
  lines.push("", "## Unresolved threads", "")
  lines.push(open.length === 0 ? "None." : open.map(threadMarkdown).join("\n\n---\n\n"))
  return lines.join("\n")
}

/** `text` as inline code, on one line, whatever backticks it holds. */
export const inlineCode = (text: string): string => {
  const flat = text.replace(/[\r\n]+/g, " ")
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((run) => run.length))
  const fence = "`".repeat(longest + 1)
  return flat.startsWith("`") || flat.endsWith("`")
    ? `${fence} ${flat} ${fence}`
    : `${fence}${flat}${fence}`
}

/**
 * The failed jobs of a pipeline, as Markdown for a model: names and stages as inline code, and
 * their links (already kept on the instance only); no logs.
 */
export const failedJobsMarkdown = (jobs: ReadonlyArray<PipelineJob>): string => {
  const failed = jobs.filter((job) => job.status === "failed")
  if (failed.length === 0) return "No failed job."
  return failed
    .map((job) => {
      const flag = job.allowFailure ? " (allowed to fail)" : ""
      const link = job.url === null ? "" : ` ${job.url}`
      return `- ${inlineCode(job.name)} (stage ${inlineCode(job.stage)})${flag}${link}`
    })
    .join("\n")
}
