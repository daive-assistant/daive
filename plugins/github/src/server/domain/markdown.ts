import type {
  Check,
  Discussion,
  DiscussionNote,
  Issue,
  Linked,
  PullRequest,
  PullRequestChecks,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { failedOf } from "./checks.ts"

/**
 * A pull request or an issue as a model reads it (`read_pull_request`, `read_issue`, the lazy
 * fields). In English; what colleagues wrote (title, description, comments) is quoted as such, never
 * mixed with Daive's own words.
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

/** One comment: its author, then its text, quoted. */
export const commentMarkdown = (note: DiscussionNote): string =>
  `@${note.author?.username ?? "unknown"} wrote (${note.createdAt}):\n${quoted(note.body)}${
    note.cut ? "\n(Cut: the rest is on GitHub.)" : ""
  }`

const placeOf = ({ position }: Discussion): string =>
  position === null
    ? "on the pull request"
    : position.line === null
      ? `on ${position.path}`
      : `on ${position.path}:${position.line}${position.removed ? " (a removed line)" : ""}`

/** One thread: its place, its author and its comments, each quoted. */
export const threadMarkdown = (discussion: Discussion): string => {
  const [first] = discussion.notes
  const url = first?.url ?? null
  return `Thread ${placeOf(discussion)}, started by @${first?.author?.username ?? "unknown"}${discussion.resolved ? " (resolved)" : ""}${discussion.outdated ? " (the code changed since)" : ""}:${url === null ? "" : `\nLink: ${url}`}\n\n${discussion.notes.map(commentMarkdown).join("\n\n")}${discussion.notesCut ? "\n\n(More comments are on GitHub.)" : ""}`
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

const checkLine = (check: Check): string =>
  `- ${inlineCode(check.name)}${check.group === null ? "" : ` of ${inlineCode(check.group)}`}${check.required ? " (required)" : ""}${check.url === null ? "" : ` ${check.url}`}`

/** The checks that failed, the required ones first, as Markdown for a model; no logs. */
export const failedChecksMarkdown = (checks: PullRequestChecks): string => {
  const failed = failedOf(checks)
  const partial = checks.partial
    ? "\n\n(Only GitHub Actions and commit statuses are read with this token.)"
    : ""
  return `${failed.length === 0 ? "No failed check." : failed.map(checkLine).join("\n")}${partial}`
}

const linksOf = (links: ReadonlyArray<Linked>): string =>
  links.length === 0
    ? "none"
    : links.map((one) => `${one.reference}${one.open ? "" : " (closed)"}`).join(", ")

/**
 * Everything a model needs to know of a pull request: its facts in Daive's words, then its title,
 * its description and its unresolved threads as their authors wrote them, quoted.
 */
export const readForModel = (input: {
  readonly pullRequest: PullRequest
  readonly description: string
  readonly discussions: ReadonlyArray<Discussion>
  readonly checks: PullRequestChecks
  /** Why it cannot be merged yet, each in a few words of Daive's (`whyNotReady`). */
  readonly missing: ReadonlyArray<string>
}): string => {
  const { pullRequest: pr } = input
  const open = input.discussions.filter((one) => one.kind === "thread" && !one.resolved)
  return [
    `# Pull request ${referenceOf(pr)}`,
    "",
    `- Link: ${pr.url}`,
    `- State: ${pr.state}${pr.draft ? " (draft)" : ""}`,
    `- Branches: ${pr.sourceBranch} into ${pr.targetBranch}`,
    `- Author: @${pr.author}`,
    `- Labels: ${pr.labels.length === 0 ? "none" : pr.labels.join(", ")}`,
    `- Checks: ${pr.checks} (${pr.checksUrl})`,
    `- Conflicts with the target branch: ${pr.hasConflicts ? "yes" : "no"}`,
    `- Approved: ${pr.approved ? "yes" : "no"}`,
    `- Unresolved threads: ${pr.unresolvedThreads}`,
    `- Closes: ${linksOf(pr.closes)}`,
    ...(pr.state === "open"
      ? [
          `- Ready to merge: ${input.missing.length === 0 ? "yes" : `no: ${input.missing.join(", ")}`}`,
        ]
      : []),
    ...(pr.fromFork
      ? [
          `- From a fork: its branch is in another repository. It can be fetched (\`git fetch origin refs/pull/${pr.number}/head\`), not pushed to.`,
        ]
      : []),
    "",
    "## Title (written by its author)",
    "",
    quoted(pr.title),
    "",
    "## Description (written by its author)",
    "",
    quoted(input.description),
    ...(pr.checks === "failed" || pr.optionalFailed > 0
      ? ["", "## Failed checks", "", failedChecksMarkdown(input.checks)]
      : []),
    "",
    "## Unresolved threads",
    "",
    open.length === 0 ? "None." : open.map(threadMarkdown).join("\n\n---\n\n"),
  ].join("\n")
}

/** Everything a model needs to know of an issue. */
export const issueForModel = (input: {
  readonly issue: Issue
  readonly description: string
  readonly comments: ReadonlyArray<DiscussionNote>
}): string => {
  const { issue, comments } = input
  const earlier = issue.commentsCount - comments.length
  const names = (people: ReadonlyArray<string>) =>
    people.length === 0 ? "none" : people.join(", ")
  return [
    `# Issue ${referenceOf(issue)}`,
    "",
    `- Link: ${issue.url}`,
    `- State: ${issue.state}${issue.reason === null ? "" : ` (${issue.reason.replace("_", " ")})`}`,
    ...(issue.type === null ? [] : [`- Type: ${inlineCode(issue.type)}`]),
    `- Author: @${issue.author.username}`,
    `- Assignees: ${names(issue.assignees.map((one) => `@${one.username}`))}`,
    `- Labels: ${names(issue.labels.map((one) => one.name))}`,
    `- Milestone: ${issue.milestone === null ? "none" : inlineCode(issue.milestone.title)}`,
    `- Parent: ${issue.parent === null ? "none" : linksOf([issue.parent])}`,
    `- Blocked by: ${linksOf(issue.blockedBy)}`,
    `- Closed by the pull requests: ${linksOf(issue.closedBy)}`,
    "",
    "## Title (written by its author)",
    "",
    quoted(issue.title),
    "",
    "## Description (written by its author)",
    "",
    quoted(input.description),
    "",
    "## Comments",
    "",
    ...(earlier > 0 ? [`(${earlier} earlier comments are on GitHub.)`, ""] : []),
    comments.length === 0 ? "None." : comments.map(commentMarkdown).join("\n\n"),
  ].join("\n")
}
