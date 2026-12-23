import { type OutputSpec, type RemoteFailed, VALUE_LIMITS, type Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec, type RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { GitHubMessages } from "../../messages.ts"
import {
  CHECK_STATUSES,
  CHECKS_STATUSES,
  CLOSE_REASONS,
  type Discussion,
} from "../../shared/model.ts"
import { referenceOf, sameRepository } from "../../shared/reference.ts"
import {
  Resolved,
  RestAssigned,
  RestLabels,
  RestNothing,
  RestRequested,
  RestUpdated,
  RestWritten,
} from "../domain/answers.ts"
import { failedOf as failedChecksOf } from "../domain/checks.ts"
import {
  labelsInputOf,
  loginsInputOf,
  missingOf,
  type NamesInput,
  reviewersInputOf,
} from "../domain/functions.ts"
import { descriptionUpdateOf, inertOf } from "../domain/inert.ts"
import { type IssueRow, type ItemRow, type PullRequestRow, subjectOfRow } from "../domain/rows.ts"
import { checkValuesOf, threadValuesOf } from "../domain/values.ts"
import type { GitHub } from "./github.ts"
import { reviewable } from "./review.ts"
import { checkFailedOf, refused, writeFailedOf, writeFunction } from "./writes.ts"

/**
 * The functions GitHub offers the code I write (`daive:github`), each on a pull request or on an
 * issue: four reads, and the writes, all made with `writeFunction` (refused while writes are off, a
 * card of exactly what leaves unless the action was approved beforehand) and sent through the one
 * door, `GitHub.write`. What must hold before a write leaves is checked when its card is drawn and
 * again when it runs. A function works on one kind of target: what both take has two names
 * (`post_comment`, `post_issue_comment`). GitHub leaves out in silence what the token has no right
 * to: its answer is read, and what is missing is said.
 */

type Input = Readonly<Record<string, Value>>
type Api = GitHub["Service"]
type Allowed = Effect.Effect<boolean>

/** A read that failed, in English for the code that called. */
export const readFailedOf = (failed: RemoteFailed) =>
  new OperationFailed({
    message: failed.message,
    reason:
      failed.reason === "missing"
        ? "GitHub does not know it, or the token cannot see it."
        : failed.reason === "refused"
          ? "GitHub refuses the token."
          : failed.reason === "notConfigured"
            ? "GitHub is not configured in Daive."
            : failed.reason === "unreachable"
              ? "GitHub did not answer. Try again later."
              : "GitHub answered with an error.",
  })

const textOf = (value: Value | undefined): string => (typeof value === "string" ? value : "")

// ——— The reads ———

const freshInput = {
  name: "fresh",
  type: "boolean",
  label: GitHubMessages.text("function.fresh"),
  help: GitHubMessages.text("function.fresh.help"),
  required: false,
  default: false,
} as const

/** What the two kinds give alike: their title, description, author, labels, page and reference. */
const COMMON: ReadonlyArray<OutputSpec> = [
  {
    name: "title",
    type: "string",
    label: GitHubMessages.text("field.title"),
    description: "Its title, as its author wrote it.",
    trust: "team",
  },
  {
    name: "description",
    type: "markdown",
    label: GitHubMessages.text("field.description"),
    description: "Its description, as its author wrote it.",
    trust: "team",
  },
  {
    name: "author",
    type: "string",
    label: GitHubMessages.text("field.author"),
    description: "The login of its author.",
    trust: "team",
  },
  {
    name: "labels",
    type: { list: "string" },
    label: GitHubMessages.text("field.labels"),
    description: "Its labels.",
    trust: "team",
  },
  {
    name: "url",
    type: "url",
    label: GitHubMessages.text("field.url"),
    description: "Its page on GitHub.",
  },
  {
    name: "reference",
    type: "string",
    label: GitHubMessages.text("field.reference"),
    description: "Its reference, e.g. acme/api#42.",
  },
]

/** `github.get_pull_request`: its fields, from the row Daive holds, or read again (`fresh`). */
export const getPullRequest = (github: Api): OperationSpec<PullRequestRow> => ({
  id: "get_pull_request",
  kind: "pull_request",
  label: GitHubMessages.text("function.getPullRequest"),
  description:
    "Read a pull request: its title, description, state, labels, reviewers, branches, head commit, approvals and checks. From what Daive last read of GitHub (it reads again every minute or so), or from GitHub now with `fresh`. The title, the description, the labels and the names are written by people.",
  inputs: [freshInput],
  outputs: [
    ...COMMON,
    {
      name: "state",
      type: { choice: ["open", "merged", "closed"] },
      label: GitHubMessages.text("field.state"),
      description: "Whether it is open, merged or closed.",
    },
    {
      name: "draft",
      type: "boolean",
      label: GitHubMessages.text("field.draft"),
      description: "Whether it is a draft.",
    },
    {
      name: "reviewers",
      type: { list: "string" },
      label: GitHubMessages.text("field.reviewers"),
      description: "Who reviewed it or was asked to: logins, and teams as org/team.",
      trust: "team",
    },
    {
      name: "source_branch",
      type: "branch",
      label: GitHubMessages.text("field.sourceBranch"),
      description: "The branch it merges from.",
      trust: "team",
    },
    {
      name: "target_branch",
      type: "branch",
      label: GitHubMessages.text("field.targetBranch"),
      description: "The branch it merges into.",
      trust: "team",
    },
    {
      name: "from_fork",
      type: "boolean",
      label: GitHubMessages.text("field.fromFork"),
      description: "Whether its branch is in another repository, which cannot be pushed to.",
    },
    {
      name: "sha",
      type: "string",
      label: GitHubMessages.text("field.sha"),
      description: "Its head commit, as read. `approve` approves this one.",
    },
    {
      name: "has_conflicts",
      type: "boolean",
      label: GitHubMessages.text("field.hasConflicts"),
      description: "Whether it conflicts with its target branch.",
    },
    {
      name: "approved",
      type: "boolean",
      label: GitHubMessages.text("field.approved"),
      description: "Whether its approval rules are met.",
    },
    {
      name: "approvals",
      type: "number",
      label: GitHubMessages.text("field.approvals"),
      description: "How many people approved it.",
    },
    {
      name: "checks",
      type: { choice: [...CHECKS_STATUSES] },
      label: GitHubMessages.text("field.checks"),
      description:
        "What its checks say together: the required ones only, or all of them when none is required; `none` without any.",
    },
    {
      name: "closes",
      type: { list: "string" },
      label: GitHubMessages.text("field.closes"),
      description: "The issues it closes when it is merged, by reference.",
      trust: "team",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row, input) =>
    (input.fresh === true
      ? Effect.map(github.wholePullRequest(row, true), (whole) => whole.row)
      : Effect.succeed(row)
    ).pipe(
      Effect.map(({ pullRequest: pr, description }) => ({
        title: pr.title,
        description,
        author: pr.author,
        labels: [...pr.labels],
        url: pr.url,
        reference: referenceOf(pr),
        state: pr.state,
        draft: pr.draft,
        reviewers: [...pr.reviewers],
        source_branch: pr.sourceBranch,
        target_branch: pr.targetBranch,
        from_fork: pr.fromFork,
        sha: pr.headSha,
        has_conflicts: pr.hasConflicts,
        approved: pr.approved,
        approvals: pr.approvedBy.length,
        checks: pr.checks,
        closes: pr.closes.map((one) => one.reference),
      })),
      Effect.mapError(readFailedOf),
    ),
})

/** The threads, reviews and comments of a pull request, as `list_threads` and the read give them. */
export const threadsOutput = {
  name: "threads",
  type: {
    list: {
      record: {
        id: "string",
        kind: { choice: ["thread", "comment", "review"] },
        body: "markdown",
        author: "string",
        file: "path",
        line: "number",
        resolved: "boolean",
        outdated: "boolean",
        replies: { list: "markdown" },
        url: "url",
      },
      required: ["id", "kind", "body", "resolved"],
    },
  },
  label: GitHubMessages.text("function.threads"),
  description:
    "Each by its first comment (body, author's login, file and line on the diff), the other comments in replies (`@author: body`), and its link. A `thread` of a review can be replied to and resolved by its id; a `comment` or the text of a `review` stands on its own and is never resolved. `outdated`: the code changed under it since.",
  trust: "team",
} as const satisfies OutputSpec

/** `github.list_threads`. */
export const listThreads = (github: Api): OperationSpec<PullRequestRow> => ({
  id: "list_threads",
  kind: "pull_request",
  label: GitHubMessages.text("function.listThreads"),
  description:
    "Read what was said on a pull request, the oldest first: the threads of its reviews, their texts, and its comments. `unresolved` keeps the open threads only. At most 200: `cut` says when some were left out. They are written by people.",
  inputs: [
    {
      name: "unresolved",
      type: "boolean",
      label: GitHubMessages.text("function.unresolved"),
      required: false,
      default: false,
    },
  ],
  outputs: [
    threadsOutput,
    {
      name: "cut",
      type: "boolean",
      label: GitHubMessages.text("function.cut"),
      description: "Some were left out: they are on GitHub.",
      trust: "own",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row, input) =>
    github.wholePullRequest(row, false).pipe(
      Effect.map((whole) => {
        const kept = whole.discussions.filter(
          (one) => input.unresolved !== true || (one.kind === "thread" && !one.resolved),
        )
        return {
          threads: threadValuesOf(kept),
          cut: whole.row.discussionsCut || kept.length > VALUE_LIMITS.list,
        }
      }),
      Effect.mapError(readFailedOf),
    ),
})

/** `github.get_checks`: the checks of its last commit. */
export const getChecks = (github: Api): OperationSpec<PullRequestRow> => ({
  id: "get_checks",
  kind: "pull_request",
  label: GitHubMessages.text("function.getChecks"),
  description:
    "Read the checks of the last commit of a pull request, those that failed first: jobs of GitHub Actions, checks of other apps, commit statuses. `required` ones hold it back; `status` counts them only, or all of them when none is required. At most 200: `total` says how many there are.",
  inputs: [freshInput],
  outputs: [
    {
      name: "status",
      type: { choice: [...CHECKS_STATUSES] },
      label: GitHubMessages.text("field.checks"),
      description: "What they say together; `none` without any.",
    },
    {
      name: "checks",
      type: {
        list: {
          record: {
            name: "string",
            group: "string",
            status: { choice: [...CHECK_STATUSES] },
            required: "boolean",
            url: "url",
          },
          required: ["name", "status", "required"],
        },
      },
      label: GitHubMessages.text("function.checks"),
      description:
        "Each check: its name, its workflow or app (`group`), its status, whether the branch requires it, its page.",
      trust: "team",
    },
    {
      name: "total",
      type: "number",
      label: GitHubMessages.text("function.total"),
      description: "How many checks GitHub has.",
    },
    {
      name: "partial",
      type: "boolean",
      label: GitHubMessages.text("function.partial"),
      description:
        "The token does not read every check: only those of GitHub Actions and commit statuses are here, none known as required.",
    },
    {
      name: "sha",
      type: "string",
      label: GitHubMessages.text("field.sha"),
      description: "The commit they ran on.",
    },
  ],
  effect: "read",
  trust: "own",
  run: (row, input) =>
    github.wholePullRequest(row, input.fresh === true).pipe(
      Effect.map(({ checks }) => ({
        status: checks.status,
        checks: checkValuesOf(checks),
        total: checks.total,
        partial: checks.partial,
        sha: checks.sha,
      })),
      Effect.mapError(readFailedOf),
    ),
})

/** `github.get_issue`: its fields and its last comments. */
export const getIssue = (github: Api): OperationSpec<IssueRow> => ({
  id: "get_issue",
  kind: "issue",
  label: GitHubMessages.text("function.getIssue"),
  description:
    "Read an issue: its title, description, state, type, labels, assignees, milestone, parent, what blocks it, and its last comments. From what Daive last read of GitHub, or from GitHub now with `fresh`. The texts and the names are written by people.",
  inputs: [freshInput],
  outputs: [
    ...COMMON,
    {
      name: "state",
      type: { choice: ["open", "closed"] },
      label: GitHubMessages.text("field.state"),
      description: "Whether it is open or closed.",
    },
    {
      name: "reason",
      type: { choice: [...CLOSE_REASONS] },
      label: GitHubMessages.text("field.reason"),
      description: "Why it is closed; null while it is open, or when GitHub does not say.",
      required: false,
    },
    {
      name: "type",
      type: "string",
      label: GitHubMessages.text("field.type"),
      description: "Its type (Bug, Feature…), or null.",
      required: false,
      trust: "team",
    },
    {
      name: "assignees",
      type: { list: "string" },
      label: GitHubMessages.text("field.assignees"),
      description: "The logins of those it is assigned to.",
      trust: "team",
    },
    {
      name: "milestone",
      type: "string",
      label: GitHubMessages.text("field.milestone"),
      description: "Its milestone, or null.",
      required: false,
      trust: "team",
    },
    {
      name: "parent",
      type: "string",
      label: GitHubMessages.text("field.parent"),
      description: "The issue it is part of, by reference, or null.",
      required: false,
    },
    {
      name: "blocked_by",
      type: { list: "string" },
      label: GitHubMessages.text("field.blockedBy"),
      description: "The open issues it waits for, by reference.",
    },
    {
      name: "comments",
      type: {
        list: {
          record: { author: "string", body: "markdown", created_at: "date", url: "url" },
          required: ["body", "created_at"],
        },
      },
      label: GitHubMessages.text("field.comments"),
      description: "Its last comments, the oldest first.",
      trust: "team",
    },
    {
      name: "cut",
      type: "boolean",
      label: GitHubMessages.text("function.cut"),
      description: "Earlier comments were left out: they are on GitHub.",
      trust: "own",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row, input) =>
    github.wholeIssue(row, input.fresh === true).pipe(
      Effect.map(({ row: { issue, description }, comments }) => ({
        title: issue.title,
        description,
        author: issue.author.username,
        labels: issue.labels.map((one) => one.name),
        url: issue.url,
        reference: referenceOf(issue),
        state: issue.state,
        reason: issue.reason,
        type: issue.type,
        assignees: issue.assignees.map((one) => one.username),
        milestone: issue.milestone?.title ?? null,
        parent: issue.parent?.reference ?? null,
        blocked_by: issue.blockedBy.filter((one) => one.open).map((one) => one.reference),
        comments: comments.slice(-VALUE_LIMITS.list).map((note) => ({
          author: note.author?.username ?? null,
          body: note.body,
          created_at: note.createdAt,
          url: note.url,
        })),
        cut: issue.commentsCount > comments.length,
      })),
      Effect.mapError(readFailedOf),
    ),
})

// ——— The writes ———

const fact = (key: Parameters<typeof GitHubMessages.text>[0], value: string) => ({
  label: GitHubMessages.text(key),
  value,
})

/** A write that GitHub refused, said for this write. */
const failedOf =
  (
    taken: string,
    refusal: { readonly message: Parameters<typeof refused>[0]; readonly reason: string },
  ) =>
  (error: RemoteError | RemoteFailed) =>
    new OperationFailed(writeFailedOf(error, taken, refusal))

/** What a write on both kinds is on, and how each is named. */
type On = "pull_request" | "issue"
const nounOf = (on: On) => (on === "issue" ? "an issue" : "a pull request")

/** The names of an input, or why none may leave. */
const namesOf = (found: NamesInput) =>
  found._tag === "Names"
    ? Effect.succeed(found.names)
    : Effect.fail(
        found._tag === "Empty"
          ? refused(GitHubMessages.text("names.none"), "No name was given. Nothing was sent.")
          : refused(
              GitHubMessages.text("names.invalid", { name: found.name }),
              `"${found.name}" cannot be a name of GitHub. Nothing was sent.`,
            ),
      )

/** GitHub took the write, but left some of it out in silence: the token has no right to it. */
const leftOut = (missing: ReadonlyArray<string>, partial: Readonly<Record<string, Value>>) =>
  new OperationFailed({
    message: GitHubMessages.text("write.leftOut", {
      names: missing.map((name) => `“${name}”`).join(", "),
    }),
    reason: `GitHub did not add ${missing.map((name) => `"${name}"`).join(", ")}: the person may lack the right. The others were added.`,
    partial,
  })

/** The facts of an addition: what is added, and what is there already. */
const additionFacts = (
  add: Parameters<typeof GitHubMessages.text>[0],
  wanted: ReadonlyArray<string>,
  held: ReadonlyArray<string>,
) => {
  const missing = missingOf(wanted, held)
  const already = wanted.filter((one) => !missing.includes(one))
  return [
    fact(add, wanted.join(", ")),
    ...(already.length === 0 ? [] : [fact("names.fact.already", already.join(", "))]),
  ]
}

/** `labels`, each one its repository has: else the first it lacks, refused. */
const knownLabels = (github: Api, row: ItemRow, labels: ReadonlyArray<string>) =>
  Effect.forEach(labels, (label) =>
    github.hasLabel(row, label).pipe(
      Effect.mapError(checkFailedOf),
      Effect.flatMap((has) =>
        has
          ? Effect.void
          : Effect.fail(
              refused(
                GitHubMessages.text("labels.unknown", { label }),
                `${subjectOfRow(row).repository} has no label "${label}": GitHub would create it. Nothing was sent.`,
              ),
            ),
      ),
    ),
  )

const labelsOutput: OutputSpec = {
  name: "labels",
  type: { list: "string" },
  label: GitHubMessages.text("field.labels"),
  description: "Its labels once GitHub took the change.",
  trust: "team",
}

const labelsRefusal = {
  message: GitHubMessages.text("labels.refused"),
  reason: "GitHub refused the labels.",
}

/** `github.add_labels`, `github.add_issue_labels`. */
export const addLabels = <R extends ItemRow>(github: Api, writesAllowed: Allowed, on: On) =>
  writeFunction<R>(
    {
      id: on === "issue" ? "add_issue_labels" : "add_labels",
      kind: on,
      label: GitHubMessages.text("function.addLabels"),
      description: `Add labels to ${nounOf(on)}. Each must be a label its repository has: one it lacks is refused, naming it, before anything is sent (GitHub would create it). Gives its labels once added. Asks the person first, unless the script was approved with this write.`,
      inputs: [
        {
          name: "labels",
          type: { list: "string" },
          label: GitHubMessages.text("field.labels"),
          help: GitHubMessages.text("function.addLabels.help"),
        },
      ],
      outputs: [labelsOutput],
      preview: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* namesOf(labelsInputOf(input.labels ?? null))
          yield* knownLabels(github, row, labels)
          return { text: null, facts: additionFacts("labels.fact.add", labels, row.labels) }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* namesOf(labelsInputOf(input.labels ?? null))
          yield* knownLabels(github, row, labels)
          const written = yield* github
            .write(row, { _tag: "AddLabels", labels }, RestLabels)
            .pipe(Effect.mapError(failedOf("the labels may have been added", labelsRefusal)))
          const held = written.map((one) => one.name)
          const missing = missingOf(labels, held)
          if (missing.length > 0) return yield* leftOut(missing, { labels: held })
          return { labels: held }
        }),
    },
    writesAllowed,
  )

/** `github.remove_labels`, `github.remove_issue_labels`. */
export const removeLabels = <R extends ItemRow>(github: Api, writesAllowed: Allowed, on: On) =>
  writeFunction<R>(
    {
      id: on === "issue" ? "remove_issue_labels" : "remove_labels",
      kind: on,
      label: GitHubMessages.text("function.removeLabels"),
      description: `Remove labels from ${nounOf(on)}; one it does not have changes nothing. Gives its labels once removed. Asks the person first, unless the script was approved with this write.`,
      inputs: [
        {
          name: "labels",
          type: { list: "string" },
          label: GitHubMessages.text("field.labels"),
          help: GitHubMessages.text("function.removeLabels.help"),
        },
      ],
      outputs: [labelsOutput],
      preview: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* namesOf(labelsInputOf(input.labels ?? null))
          const absent = missingOf(labels, row.labels)
          return {
            text: null,
            facts: [
              fact("labels.fact.remove", labels.join(", ")),
              ...(absent.length === 0 ? [] : [fact("labels.fact.absent", absent.join(", "))]),
            ],
          }
        }),
      run: (row, input) =>
        Effect.gen(function* () {
          const labels = yield* namesOf(labelsInputOf(input.labels ?? null))
          const now: ItemRow = yield* github.current(row).pipe(Effect.mapError(checkFailedOf))
          let held: ReadonlyArray<string> = now.labels
          // GitHub takes one at a time: what is left on it is given when one is refused.
          for (const label of labels.filter((one) => missingOf([one], now.labels).length === 0)) {
            const written = yield* github
              .write(row, { _tag: "RemoveLabel", label }, RestLabels)
              .pipe(
                Effect.mapError((error) => {
                  const failed = failedOf("the label may have been removed", labelsRefusal)(error)
                  return new OperationFailed({
                    message: failed.message,
                    reason: `Label "${label}" was not removed: ${failed.reason}`,
                    partial: { labels: [...held] },
                  })
                }),
              )
            held = written.map((one) => one.name)
          }
          return { labels: [...held] }
        }),
    },
    writesAllowed,
  )

/**
 * The people and the teams `input` asks a review of: a team is one of the repository's owner, and
 * nobody reviews their own pull request.
 */
const reviewersOf = (row: PullRequestRow, input: Input) =>
  Effect.gen(function* () {
    const names = yield* namesOf(reviewersInputOf(input.reviewers ?? null))
    const { repository, author } = row.pullRequest
    const owner = repository.split("/")[0] ?? ""
    const teams = names.filter((name) => name.includes("/"))
    const people = names.filter((name) => !name.includes("/"))
    const foreign = teams.find((team) => !sameRepository(team.split("/")[0] ?? "", owner))
    if (foreign !== undefined) {
      return yield* refused(
        GitHubMessages.text("reviewers.otherOwner", { team: foreign, owner }),
        `"${foreign}" is not a team of ${owner}, which has the repository. Nothing was sent.`,
      )
    }
    if (missingOf([author], people).length === 0) {
      return yield* refused(
        GitHubMessages.text("reviewers.author", { name: author }),
        `"${author}" wrote the pull request: GitHub does not let them review it. Nothing was sent.`,
      )
    }
    return { names, people, teams: teams.map((team) => team.split("/")[1] ?? ""), owner }
  })

/** `github.add_reviewers`. */
export const addReviewers = (github: Api, writesAllowed: Allowed) =>
  writeFunction<PullRequestRow>(
    {
      id: "add_reviewers",
      kind: "pull_request",
      label: GitHubMessages.text("function.addReviewers"),
      description:
        "Ask people, by their logins, or teams (`org/team`) to review a pull request, besides those asked already; someone who reviewed it is asked again. GitHub refuses the whole call for someone who cannot see the repository. Gives whose review is awaited now. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "reviewers",
          type: { list: "string" },
          label: GitHubMessages.text("field.reviewers"),
          help: GitHubMessages.text("function.addReviewers.help"),
        },
      ],
      outputs: [
        {
          name: "awaited",
          type: { list: "string" },
          label: GitHubMessages.text("function.awaited"),
          description: "Whose review is awaited, as GitHub kept them: logins, and teams.",
          trust: "team",
        },
      ],
      preview: (row, input) =>
        Effect.map(reviewersOf(row, input), ({ names }) => ({
          text: null,
          facts: [fact("reviewers.fact.add", names.join(", "))],
        })),
      run: (row, input) =>
        Effect.gen(function* () {
          const { names, people, teams, owner } = yield* reviewersOf(row, input)
          const written = yield* github
            .write(row, { _tag: "AddReviewers", people, teams }, RestRequested)
            .pipe(
              Effect.mapError(
                failedOf("the reviewers may have been asked", {
                  message: GitHubMessages.text("reviewers.refused"),
                  reason:
                    "GitHub refused the reviewers: one of them does not exist, or cannot see the repository. Nothing was changed.",
                }),
              ),
            )
          const awaited = [
            ...(written.requested_reviewers ?? []).map((one) => one.login),
            ...(written.requested_teams ?? []).map((one) => `${owner}/${one.slug}`),
          ]
          const missing = missingOf(names, awaited)
          if (missing.length > 0) return yield* leftOut(missing, { awaited })
          return { awaited }
        }),
    },
    writesAllowed,
  )

/** `github.add_assignees`, `github.add_issue_assignees`. */
export const addAssignees = <R extends ItemRow>(github: Api, writesAllowed: Allowed, on: On) =>
  writeFunction<R>(
    {
      id: on === "issue" ? "add_issue_assignees" : "add_assignees",
      kind: on,
      label: GitHubMessages.text("function.addAssignees"),
      description: `Assign ${nounOf(on)} to people, by their logins, besides those it is assigned to. GitHub leaves out in silence someone it cannot be assigned to: the call then fails, naming them. Gives everyone it is assigned to. Asks the person first, unless the script was approved with this write.`,
      inputs: [
        {
          name: "assignees",
          type: { list: "string" },
          label: GitHubMessages.text("field.assignees"),
          help: GitHubMessages.text("function.addAssignees.help"),
        },
      ],
      outputs: [
        {
          name: "assignees",
          type: { list: "string" },
          label: GitHubMessages.text("field.assignees"),
          description: "The logins of everyone it is assigned to, as GitHub kept them.",
          trust: "team",
        },
      ],
      preview: (row, input) =>
        Effect.map(namesOf(loginsInputOf(input.assignees ?? null)), (names) => ({
          text: null,
          facts: additionFacts("assignees.fact.add", names, subjectOfRow(row).assignees),
        })),
      run: (row, input) =>
        Effect.gen(function* () {
          const names = yield* namesOf(loginsInputOf(input.assignees ?? null))
          const written = yield* github
            .write(row, { _tag: "AddAssignees", assignees: names }, RestAssigned)
            .pipe(
              Effect.mapError(
                failedOf("it may have been assigned", {
                  message: GitHubMessages.text("assignees.refused"),
                  reason: "GitHub refused the assignees.",
                }),
              ),
            )
          const assignees = (written.assignees ?? []).map((one) => one.login)
          const missing = missingOf(names, assignees)
          if (missing.length > 0) return yield* leftOut(missing, { assignees })
          return { assignees }
        }),
    },
    writesAllowed,
  )

/** The text of a comment as it leaves, or why there is none. */
const commentOf = (input: Input) => {
  const body = textOf(input.body).trim()
  return body === ""
    ? Effect.fail(
        refused(GitHubMessages.text("comment.empty"), "The comment has no text. Nothing was sent."),
      )
    : Effect.succeed(inertOf(body))
}

const bodyInput = {
  name: "body",
  type: "markdown",
  label: GitHubMessages.text("function.body"),
} as const

const commentUrl: OutputSpec = {
  name: "url",
  type: "url",
  label: GitHubMessages.text("function.commentUrl"),
  description: "The link of the comment on GitHub.",
}

const commentRefusal = {
  message: GitHubMessages.text("comment.refused"),
  reason: "GitHub refused the comment.",
}

/** `github.post_comment`, `github.post_issue_comment`: Claude's in a session too. */
export const postComment = <R extends ItemRow>(github: Api, writesAllowed: Allowed, on: On) =>
  writeFunction<R>(
    {
      id: on === "issue" ? "post_issue_comment" : "post_comment",
      kind: on,
      label: GitHubMessages.text("operation.postComment"),
      description: `Comment on ${nounOf(on)}, after the person confirms it. Mentions, closing words (\`Fixes #12\`) and commands are made inert: nobody is notified by name, no issue closes, nothing runs. Gives the link of the comment. Refused while the person has not allowed writes to GitHub.`,
      inputs: [bodyInput],
      outputs: [commentUrl],
      preview: (_row, input) => Effect.map(commentOf(input), (text) => ({ text, facts: [] })),
      allow: GitHubMessages.text("comment.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const body = yield* commentOf(input)
          const written = yield* github
            .write(row, { _tag: "Comment", body }, RestWritten)
            .pipe(Effect.mapError(failedOf("the comment may have been posted", commentRefusal)))
          return { url: written.html_url }
        }),
    },
    writesAllowed,
  )

const threadInput = {
  name: "thread",
  type: "string",
  label: GitHubMessages.text("function.thread"),
  help: GitHubMessages.text("function.thread.help"),
} as const

/** The thread `input` names, read now, or why it is none of this pull request. */
const threadOf = (github: Api, row: PullRequestRow, input: Input) =>
  Effect.gen(function* () {
    const id = textOf(input.thread).trim()
    const { discussions } = yield* github
      .wholePullRequest(row, true)
      .pipe(Effect.mapError(checkFailedOf))
    const found = discussions.find((one) => one.id === id)
    if (found?.kind === "thread") return found
    return yield* found === undefined
      ? refused(
          GitHubMessages.text("thread.notHere"),
          `${referenceOf(row.pullRequest)} has no thread "${id}" that Daive read: give the id of one of its threads (list_threads). Nothing was sent.`,
        )
      : refused(
          GitHubMessages.text("thread.notAThread"),
          `"${id}" is a ${found.kind}, not a thread of a review: it takes no reply and cannot be resolved. Nothing was sent.`,
        )
  })

/** Where a thread is, as its card names it. */
const placeOfThread = ({ position, notes }: Discussion): string => {
  const author = notes[0]?.author?.username
  const place =
    position === null
      ? ""
      : position.line === null
        ? position.path
        : `${position.path}:${position.line}`
  return [place, author === undefined ? "" : `@${author}`].filter((one) => one !== "").join(" · ")
}

/** `github.reply_to_thread`: on the thread's first comment, which GitHub names it by. */
export const replyToThread = (github: Api, writesAllowed: Allowed) =>
  writeFunction<PullRequestRow>(
    {
      id: "reply_to_thread",
      kind: "pull_request",
      label: GitHubMessages.text("function.replyToThread"),
      description:
        "Reply in a thread of a review (`thread`, its id from list_threads; one of another pull request is refused). Mentions, closing words and commands are made inert. Gives the link of the reply. Asks the person first, unless the script was approved with this write.",
      inputs: [threadInput, bodyInput],
      outputs: [commentUrl],
      preview: (row, input) =>
        Effect.gen(function* () {
          const text = yield* commentOf(input)
          const thread = yield* threadOf(github, row, input)
          return { text, facts: [fact("comment.fact.reply", placeOfThread(thread))] }
        }),
      allow: GitHubMessages.text("comment.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const body = yield* commentOf(input)
          const thread = yield* threadOf(github, row, input)
          const comment = thread.notes[0]?.databaseId ?? null
          if (comment === null) {
            return yield* refused(
              GitHubMessages.text("thread.notHere"),
              "GitHub does not say which comment opens this thread. Nothing was sent.",
            )
          }
          const written = yield* github
            .write(row, { _tag: "Reply", comment, body }, RestWritten)
            .pipe(Effect.mapError(failedOf("the reply may have been posted", commentRefusal)))
          return { url: written.html_url }
        }),
    },
    writesAllowed,
  )

/** `github.resolve_thread`. */
export const resolveThread = (github: Api, writesAllowed: Allowed) =>
  writeFunction<PullRequestRow>(
    {
      id: "resolve_thread",
      kind: "pull_request",
      label: GitHubMessages.text("function.resolveThread"),
      description:
        "Resolve a thread of a review (`thread`, its id from list_threads; one of another pull request is refused). One resolved already is left as it is, and nothing is sent. Asks the person first, unless the script was approved with this write.",
      inputs: [threadInput],
      outputs: [
        {
          name: "resolved",
          type: "boolean",
          label: GitHubMessages.text("function.resolved"),
          description: "Whether the thread is resolved now.",
        },
      ],
      preview: (row, input) =>
        Effect.map(threadOf(github, row, input), (thread) => ({
          text: null,
          facts: [
            fact(
              thread.resolved ? "thread.fact.already" : "thread.fact.resolve",
              placeOfThread(thread),
            ),
          ],
        })),
      run: (row, input) =>
        Effect.gen(function* () {
          const thread = yield* threadOf(github, row, input)
          if (thread.resolved) return { resolved: true }
          const { resolveReviewThread } = yield* github
            .write(row, { _tag: "Resolve", thread: thread.id }, Resolved)
            .pipe(
              Effect.mapError(
                failedOf("the thread may have been resolved", {
                  message: GitHubMessages.text("thread.refused"),
                  reason: "GitHub refused to resolve the thread.",
                }),
              ),
            )
          return { resolved: resolveReviewThread?.thread?.isResolved ?? false }
        }),
    },
    writesAllowed,
  )

/** The description `input` writes over the one read (`row`), or why it may not leave. */
const descriptionOf = (row: ItemRow, input: Input) =>
  Effect.gen(function* () {
    if (row.descriptionCut) {
      return yield* refused(
        GitHubMessages.text("description.tooLong"),
        "The description is longer than Daive holds: it cannot write over it. Nothing was sent.",
      )
    }
    const update = descriptionUpdateOf(row.description, textOf(input.description))
    if (update._tag === "InHtmlBlock") {
      return yield* refused(
        GitHubMessages.text("description.inHtmlBlock"),
        `A line sits inside an HTML block of the description, where Daive cannot keep a mention from notifying: a new line, or one with an @ (or a tag such as <select>) that may not have acted until now. Put a blank line before it, or take that out. Nothing was sent. The line: ${update.line}`,
      )
    }
    return update
  })

const sameText = (a: string, b: string) =>
  a.split(/\r?\n/).join("\n") === b.split(/\r?\n/).join("\n")

/** `github.update_description`, `github.update_issue_description`. */
export const updateDescription = <R extends ItemRow>(github: Api, writesAllowed: Allowed, on: On) =>
  writeFunction<R>(
    {
      id: on === "issue" ? "update_issue_description" : "update_description",
      kind: on,
      label: GitHubMessages.text("function.updateDescription"),
      description: `Replace the description of ${nounOf(on)}. It is written over the description Daive read (${on === "issue" ? "get_issue" : "get_pull_request"} gives it): when GitHub's has changed since, nothing is sent and it is refused, so that nobody's edit is lost; call again once Daive has read it again. A line already in it is sent as it is, mentions and closing words included; on a new or changed line they are made inert, as they are on a line already there that could start to act because the lines around it changed. A new line inside an HTML block is refused. Nothing is sent when nothing changes. Asks the person first, unless the script was approved with this write.`,
      inputs: [
        {
          name: "description",
          type: "markdown",
          label: GitHubMessages.text("field.description"),
          multiline: true,
        },
      ],
      outputs: [
        {
          name: "changed",
          type: "boolean",
          label: GitHubMessages.text("description.changedOutput"),
          description: "Whether it was sent: false when it was the same as the one read.",
        },
        {
          name: "description",
          type: "markdown",
          label: GitHubMessages.text("field.description"),
          description: "The description as it was sent, what was made inert included.",
          trust: "team",
        },
      ],
      preview: (row, input) =>
        Effect.map(descriptionOf(row, input), (update) =>
          update._tag === "Unchanged"
            ? {
                text: null,
                facts: [fact("description.fact.unchanged", referenceOf(subjectOfRow(row)))],
              }
            : {
                text: update.text,
                facts: [
                  fact("description.fact.added", update.added.join("\n")),
                  fact("description.fact.removed", update.removed.join("\n")),
                ],
              },
        ),
      run: (row, input) =>
        Effect.gen(function* () {
          const update = yield* descriptionOf(row, input)
          if (update._tag === "Unchanged") return { changed: false, description: row.description }
          // Read again just before: an edit made on GitHub since Daive read it is never lost.
          const now: ItemRow = yield* github.current(row).pipe(Effect.mapError(checkFailedOf))
          if (!sameText(now.description, row.description)) {
            return yield* refused(
              GitHubMessages.text("description.changed"),
              "The description changed on GitHub since Daive read it: nothing was sent. Call again once Daive has read it again (within a minute).",
            )
          }
          yield* github
            .write(row, { _tag: "SetDescription", of: on, description: update.text }, RestUpdated)
            .pipe(
              Effect.mapError(
                failedOf("the description may have been changed", {
                  message: GitHubMessages.text("description.refused"),
                  reason: "GitHub refused the description.",
                }),
              ),
            )
          return { changed: true, description: update.text }
        }),
    },
    writesAllowed,
  )

/** The runs of GitHub Actions with a failed job on its last commit, read now, or why there is none. */
const failedRunsOf = (github: Api, row: PullRequestRow) =>
  Effect.gen(function* () {
    const { checks } = yield* github
      .wholePullRequest(row, true)
      .pipe(Effect.mapError(checkFailedOf))
    const failed = failedChecksOf(checks).filter((check) => check.runId !== null)
    if (failed.length === 0) {
      return yield* refused(
        GitHubMessages.text("rerun.none"),
        `No job of GitHub Actions failed on the last commit of ${referenceOf(row.pullRequest)} (a check of another app is run again there). Nothing was started.`,
      )
    }
    return {
      names: failed.map((check) => check.name),
      runs: [...new Set(failed.flatMap(({ runId }) => (runId === null ? [] : [runId])))],
    }
  })

/** `github.rerun_failed_jobs`. */
export const rerunFailedJobs = (github: Api, writesAllowed: Allowed) =>
  writeFunction<PullRequestRow>(
    {
      id: "rerun_failed_jobs",
      kind: "pull_request",
      label: GitHubMessages.text("function.rerunFailedJobs"),
      description:
        "Run again the failed jobs of GitHub Actions on the last commit of a pull request, read from GitHub now: only those that failed, and the jobs that need them. Refused when none did. Gives the ids of the runs started again; when one is refused part way, `runs` says which were. Asks the person first, unless the script was approved with this write.",
      inputs: [],
      outputs: [
        {
          name: "runs",
          type: { list: "number" },
          label: GitHubMessages.text("rerun.runs"),
          description: "The runs of GitHub Actions started again, by id.",
        },
      ],
      preview: (row) =>
        Effect.map(failedRunsOf(github, row), ({ names }) => ({
          text: null,
          facts: [fact("rerun.fact.jobs", names.join(", "))],
        })),
      allow: GitHubMessages.text("rerun.allow"),
      run: (row) =>
        Effect.gen(function* () {
          const { runs } = yield* failedRunsOf(github, row)
          const started: Array<number> = []
          for (const run of runs) {
            yield* github.write(row, { _tag: "RerunFailed", run }, RestNothing).pipe(
              Effect.mapError((error) => {
                const failed = failedOf("the jobs may have been started", {
                  message: GitHubMessages.text("rerun.refused"),
                  reason: "GitHub refused to run the jobs again: the run may not be over.",
                })(error)
                return new OperationFailed({
                  message: failed.message,
                  reason: `Run ${run}: ${failed.reason}`,
                  partial: { runs: [...started] },
                })
              }),
            )
            started.push(run)
          }
          return { runs: started }
        }),
    },
    writesAllowed,
  )

/** The commit an approval is of: the head Daive read; a `sha` given must be it, or its start. */
const shaOf = (row: PullRequestRow, input: Input) => {
  const { headSha } = row.pullRequest
  const given = textOf(input.sha).trim().toLowerCase()
  return given === "" || (given.length >= 7 && headSha.startsWith(given))
    ? Effect.succeed(headSha)
    : Effect.fail(
        refused(
          GitHubMessages.text("approve.notRead"),
          `"${given}" is not the head commit Daive read (${headSha}). Nothing was approved.`,
        ),
      )
}

/** That the pull request may be approved at `sha`: its head has not moved, and it is not mine. */
const approvable = (github: Api, row: PullRequestRow, sha: string) =>
  Effect.gen(function* () {
    const now = yield* reviewable(github, row, "APPROVE", [])
    if (now.pullRequest.headSha !== sha) {
      return yield* refused(
        GitHubMessages.text("approve.moved"),
        "The branch has moved past the commit Daive read. Nothing was approved: read it again and call again.",
      )
    }
  })

/** `github.approve`. */
export const approve = (github: Api, writesAllowed: Allowed) =>
  writeFunction<PullRequestRow>(
    {
      id: "approve",
      kind: "pull_request",
      label: GitHubMessages.text("function.approve"),
      description:
        "Approve a pull request, at the head commit Daive read (`sha` of get_pull_request): its head is read again just before, and refused when it has moved, so that what is approved is what was read. A `sha` given must be that commit (in full, or its first characters). Refused on the person's own pull request. Gives the commit approved, in full. Asks the person first, unless the script was approved with this write.",
      inputs: [
        {
          name: "sha",
          type: "string",
          label: GitHubMessages.text("field.sha"),
          help: GitHubMessages.text("function.approve.sha.help"),
          required: false,
        },
      ],
      outputs: [
        {
          name: "sha",
          type: "string",
          label: GitHubMessages.text("field.sha"),
          description: "The commit approved.",
        },
      ],
      preview: (row, input) =>
        Effect.gen(function* () {
          const sha = yield* shaOf(row, input)
          yield* approvable(github, row, sha)
          return {
            text: null,
            facts: [
              fact("review.fact.commit", sha.slice(0, 7)),
              fact("approve.fact.branch", row.pullRequest.sourceBranch),
            ],
          }
        }),
      allow: GitHubMessages.text("approve.allow"),
      run: (row, input) =>
        Effect.gen(function* () {
          const sha = yield* shaOf(row, input)
          yield* approvable(github, row, sha)
          yield* github
            .write(
              row,
              { _tag: "Review", event: "APPROVE", sha, body: "", comments: [] },
              RestWritten,
            )
            .pipe(
              Effect.mapError(
                failedOf("it may have been approved", {
                  message: GitHubMessages.text("approve.refused"),
                  reason: "GitHub refused the approval. Nothing was approved.",
                }),
              ),
            )
          return { sha }
        }),
    },
    writesAllowed,
  )

/** The functions of the code I write on a pull request, but the review's. */
export const pullRequestFunctionsOf = (
  github: Api,
  writesAllowed: Allowed,
): ReadonlyArray<OperationSpec<PullRequestRow>> => [
  getPullRequest(github),
  listThreads(github),
  getChecks(github),
  postComment(github, writesAllowed, "pull_request"),
  replyToThread(github, writesAllowed),
  resolveThread(github, writesAllowed),
  addLabels(github, writesAllowed, "pull_request"),
  removeLabels(github, writesAllowed, "pull_request"),
  addReviewers(github, writesAllowed),
  addAssignees(github, writesAllowed, "pull_request"),
  updateDescription(github, writesAllowed, "pull_request"),
  rerunFailedJobs(github, writesAllowed),
  approve(github, writesAllowed),
]

/** Those on an issue. */
export const issueFunctionsOf = (
  github: Api,
  writesAllowed: Allowed,
): ReadonlyArray<OperationSpec<IssueRow>> => [
  getIssue(github),
  postComment(github, writesAllowed, "issue"),
  addLabels(github, writesAllowed, "issue"),
  removeLabels(github, writesAllowed, "issue"),
  addAssignees(github, writesAllowed, "issue"),
  updateDescription(github, writesAllowed, "issue"),
]
