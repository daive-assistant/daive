import {
  FieldReadFailed,
  type StageInfo,
  type TargetGroup,
  TargetMissing,
  type TargetRef,
  TargetUnreachable,
  VALUE_LIMITS,
  type ViewInfo,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import {
  Catalog,
  filterInfoOf,
  type LinkDecl,
  type OperationSpec,
  PluginSettings,
  Store,
  type TargetKind,
  targetKind,
  Workspaces,
} from "@daive/sdk/server"
import { Effect, Stream, SubscriptionRef } from "effect"
import { GitHubMessages } from "../../messages.ts"
import {
  CHECKS_STATUSES,
  type GitHubFailed,
  type StageInfo as GitHubStageInfo,
  ISSUE_KIND,
  type Issue,
  type Linked,
  PULL_REQUEST_KIND,
  type PullRequest,
  REVIEW_DECISIONS,
} from "../../shared/model.ts"
import { whyNotReady } from "../../shared/ready.ts"
import {
  issueRoute,
  originOf,
  parseAnyReference,
  parseReference,
  pullRequestRoute,
  referenceOf,
} from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import {
  commentMarkdown,
  failedChecksMarkdown,
  issueForModel,
  readForModel,
  threadMarkdown,
} from "../domain/markdown.ts"
import {
  type IssueRow,
  type ItemRow,
  issueRowOf,
  type PullRequestRow,
  pullRequestRowOf,
  subjectOfRow,
} from "../domain/rows.ts"
import {
  ISSUE_STAGES,
  issueStageOf,
  reviewDecisionOf,
  STAGES,
  stagesOf,
  VIEWS,
  viewOf,
} from "../domain/stages.ts"
import { threadValuesOf } from "../domain/values.ts"
import { repositoryGroupsOf, workspaceFor } from "../domain/workspace.ts"
import {
  issueFunctionsOf,
  postComment,
  pullRequestFunctionsOf,
  readFailedOf,
  threadsOutput,
} from "./functions.ts"
import { GitHub } from "./github.ts"
import { draftReview, postReview } from "./review.ts"
import { readSettings } from "./settings.ts"
import type { Sources, SyncedKind } from "./sources.ts"
import { type Filters, idsOf, type Views, viewInfoOf } from "./views.ts"

/**
 * The two kinds of the catalog, a pull request and an issue, and their reads for Claude: kinds of
 * the plugin's store (the core publishes the copied rows itself), each target a row.
 */

/** The kinds' names in the plugin; the core says `github.pull_request` and `github.issue`. */
export const PULL_REQUEST = "pull_request"
export const ISSUE = "issue"

/** The reads for Claude, by their names in the plugin. */
export const READ_PULL_REQUEST = "read_pull_request"
export const READ_ISSUE = "read_issue"

const M = GitHubMessages

/** The relations the two kinds declare. */
const RELATIONS = {
  closes: "github.closes",
  parent: "github.parent",
  blockedBy: "github.blocked_by",
} as const

const linkTo =
  (relation: string) =>
  ({ id }: Linked): LinkDecl => ({
    relation,
    to: { ref: { kind: ISSUE_KIND, id } },
    certainty: "certain",
  })

/**
 * What a stage means to the kinds linked to a pull request: open while it is, ready to merge
 * once it is.
 */
const traitOf = (stage: GitHubStageInfo["id"]): NonNullable<StageInfo["trait"]> =>
  stage === "ready" ? "readyToMerge" : "open"

/** The plugin's stages as the catalog's: what a binding's `recommendAt` names. */
export const CATALOG_STAGES: ReadonlyArray<StageInfo> = STAGES.map((stage) => ({
  id: stage.id,
  label: stage.label,
  rule: stage.rule,
  tone: stage.tone,
  trait: traitOf(stage.id),
  empty: stage.empty,
  block: stage.block,
}))

/** A view of the plugin as the catalog's. */
const catalogViewOf = (view: ViewInfo): ViewInfo => ({
  id: view.id,
  label: view.label,
  stages: [...view.stages],
  ...(view.custom === true ? { custom: true } : {}),
})

const unreachable = (failed: GitHubFailed) => new TargetUnreachable({ message: failed.message })
const readFailed = (failed: GitHubFailed) => new FieldReadFailed({ message: failed.message })
const missing = (kind: string, id: string) =>
  new TargetMissing({ ref: { kind, id }, message: M.text("kind.missing") })

/** The local branch of a pull request: its own, or one of Daive's for a fork's. */
const branchOf = (pr: PullRequest) => (pr.fromFork ? `pull-${pr.number}` : pr.sourceBranch)

/** The branch and the default name of the work on an issue: its number, never its title. */
const issueName = (issue: Issue) => `issue-${issue.number}`

/** What the two kinds are made of. */
export interface KindInput {
  readonly github: GitHub["Service"]
  readonly sources: Sources
  readonly views: Views
  readonly filters: Filters
  /** The address of the server now, or `null` while it is not configured. */
  readonly origin: Effect.Effect<string | null>
  /** The repositories a space may follow, by name, at once and then on every change. */
  readonly repositories: Stream.Stream<ReadonlyArray<TargetGroup>>
}

/** What the two kinds share: what a space follows of them, and a text read as a reference. */
const sharedOf = (input: KindInput, kind: SyncedKind) => {
  const { github, sources } = input
  const whole = kind === "issue" ? ISSUE_KIND : PULL_REQUEST_KIND
  return {
    label: M.text("field.repository"),
    plural: M.text("kind.repositories"),
    follow: ({
      groups,
      targets,
    }: {
      readonly groups: ReadonlyArray<string>
      readonly targets: ReadonlyArray<{ readonly id: string; readonly label: string | null }>
    }) =>
      Effect.gen(function* () {
        const found = yield* Effect.forEach(
          targets,
          ({ id, label }) => {
            const named = label === null ? null : parseReference(label)
            if (named !== null) return Effect.succeed(named)
            const read: Effect.Effect<ItemRow | null, GitHubFailed> =
              kind === "issue" ? github.issue(id) : github.pullRequest(id)
            return read.pipe(
              Effect.map((row) => {
                if (row === null) return null
                const { repository, number } = subjectOfRow(row)
                return { repository, number }
              }),
              Effect.orElseSucceed(() => null),
            )
          },
          { concurrency: 4 },
        )
        yield* sources.ask(kind, {
          repositories: groups,
          items: found.filter((one) => one !== null),
        })
      }),
    /**
     * A reference does not say whether it is a pull request or an issue, and both kinds are given
     * it: one read tells, and the other kind answers `null`. An address says it by itself.
     */
    parse: (
      text: string,
      from?: { readonly guessed: boolean },
    ): Effect.Effect<TargetRef | null, TargetUnreachable> =>
      Effect.gen(function* () {
        const origin = yield* input.origin
        if (origin === null) return null
        const ref = parseAnyReference(text, originOf(origin))
        if (ref === null || (ref.kind !== null && ref.kind !== kind)) return null
        const { repository, number } = ref
        // A guess is anybody's word: it has nothing read nor followed.
        const found = yield* from?.guessed === true
          ? github.heldIdOf({ repository, number })
          : github.idOf({ repository, number }).pipe(Effect.mapError(unreachable))
        return found?.kind === kind ? { kind: whole, id: found.id } : null
      }),
  }
}

/** The pull request kind: its fields, stages, views and filters; its targets are rows. */
export const pullRequestKind = (input: KindInput): TargetKind<PullRequestRow> => {
  const { github, sources, views, filters } = input
  const shared = sharedOf(input, "pull_request")
  const me = () => SubscriptionRef.getUnsafe(sources.me)
  const stagesNow = (row: PullRequestRow) => stagesOf(row.pullRequest)
  return targetKind<PullRequestRow>({
    kind: PULL_REQUEST,
    // The copied pull requests: one opened by its reference is still resolved, for a launch from
    // its page.
    store: {
      query: { kind: PULL_REQUEST, source: { name: "synced", key: SYNCED_KEY } },
      entityOf: pullRequestRowOf,
    },
    label: M.text("kind.pullRequest"),
    plural: M.text("kind.pullRequests"),
    modelName: "pull request",
    // Titles are written by colleagues.
    trust: "team",
    fields: {
      number: {
        type: "number",
        label: M.text("field.number"),
        description: "Number of the pull request in its repository, e.g. 42.",
        trust: "own",
      },
      repository: {
        type: "string",
        label: M.text("field.repository"),
        description: "Full name of its repository, e.g. acme/api.",
        trust: "own",
      },
      source_branch: {
        type: "branch",
        label: M.text("field.sourceBranch"),
        description: "Branch it merges from.",
        trust: "team",
      },
      target_branch: {
        type: "branch",
        label: M.text("field.targetBranch"),
        description: "Branch it merges into.",
        trust: "team",
      },
      default_branch: {
        type: "branch",
        label: M.text("field.defaultBranch"),
        description: "Default branch of its repository, or null when GitHub does not say.",
        trust: "team",
      },
      from_fork: {
        type: "boolean",
        label: M.text("field.fromFork"),
        description:
          "Whether its branch is in another repository: it can be read and reviewed, not pushed to.",
        trust: "own",
      },
      head_sha: {
        type: "string",
        label: M.text("field.sha"),
        description: "Its head commit.",
        trust: "own",
      },
      author: {
        type: "string",
        label: M.text("field.author"),
        description: "Login of its author.",
        trust: "team",
      },
      labels: {
        type: { list: "string" },
        label: M.text("field.labels"),
        description: "Its labels.",
        trust: "team",
      },
      draft: {
        type: "boolean",
        label: M.text("field.draft"),
        description: "Whether it is a draft.",
        trust: "own",
      },
      has_conflicts: {
        type: "boolean",
        label: M.text("field.hasConflicts"),
        description: "Whether it conflicts with its target branch.",
        trust: "own",
      },
      approved: {
        type: "boolean",
        label: M.text("field.approved"),
        description: "Whether its approval rules are met.",
        trust: "own",
      },
      review_decision: {
        type: { choice: [...REVIEW_DECISIONS] },
        label: M.text("field.reviewDecision"),
        description:
          "What its reviews say together: approved, changes_requested, or review_required.",
        trust: "own",
      },
      checks: {
        type: { choice: [...CHECKS_STATUSES] },
        label: M.text("field.checks"),
        description:
          "What the checks of its head commit say together: the required ones only, or all of them when none is required.",
        trust: "own",
      },
      checks_url: {
        type: "url",
        label: M.text("field.checksUrl"),
        description: "Link to its checks.",
        trust: "own",
      },
      unresolved_threads_count: {
        type: "number",
        label: M.text("field.threadsCount"),
        description: "Number of unresolved threads.",
        trust: "own",
      },
      closes: {
        type: { list: "string" },
        label: M.text("field.closes"),
        description: "The issues it closes when it is merged, by reference.",
        trust: "own",
      },
      updated_at: {
        type: "date",
        label: M.text("field.updatedAt"),
        description: "When it last changed on GitHub.",
        trust: "own",
      },
      description: {
        type: "markdown",
        label: M.text("field.description"),
        description: "Its description, as its author wrote it.",
        trust: "team",
        // The row keeps it: no read of GitHub.
        read: (row) => Effect.succeed(row.description),
      },
      unresolved_threads: {
        type: { list: "markdown" },
        label: M.text("field.threads"),
        description: "Each unresolved thread: its place (file:line), its author and its comments.",
        trust: "team",
        read: (row) =>
          github.wholePullRequest(row, false).pipe(
            Effect.map(({ discussions }) =>
              discussions
                .filter((one) => one.kind === "thread" && !one.resolved)
                .slice(0, VALUE_LIMITS.list)
                .map(threadMarkdown),
            ),
            Effect.mapError(readFailed),
          ),
      },
      failed_jobs: {
        type: "markdown",
        label: M.text("field.failedChecks"),
        description:
          "The failed checks of its head commit, the required ones first, with links; no logs.",
        trust: "team",
        read: (row) =>
          github.wholePullRequest(row, false).pipe(
            Effect.map(({ checks }) => failedChecksMarkdown(checks)),
            Effect.mapError(readFailed),
          ),
      },
    },
    stages: CATALOG_STAGES,
    identify: ({ pullRequest: pr }) => ({
      id: pr.id,
      label: referenceOf(pr),
      title: pr.title,
      url: pr.url,
      href: pullRequestRoute(pr),
      // Default names are keys, never titles.
      name: branchOf(pr),
    }),
    values: ({ pullRequest: pr }) => ({
      number: pr.number,
      repository: pr.repository,
      source_branch: pr.sourceBranch,
      target_branch: pr.targetBranch,
      default_branch: pr.defaultBranch,
      from_fork: pr.fromFork,
      head_sha: pr.headSha,
      author: pr.author,
      labels: [...pr.labels],
      draft: pr.draft,
      has_conflicts: pr.hasConflicts,
      approved: pr.approved,
      review_decision: reviewDecisionOf(pr),
      checks: pr.checks,
      checks_url: pr.checksUrl,
      unresolved_threads_count: pr.unresolvedThreads,
      closes: pr.closes.map((one) => one.reference),
      updated_at: pr.updatedAt,
    }),
    // A closed or merged one is at no stage: nothing is next.
    stagesOf: (row) => (row.pullRequest.state === "open" ? stagesNow(row) : []),
    branchOf: (row) => branchOf(row.pullRequest),
    // GitHub keeps the head of every pull request in its own repository, a fork's too.
    branchRefOf: ({ pullRequest: pr }) => (pr.fromFork ? `refs/pull/${pr.number}/head` : null),
    outside: (row) => row.pullRequest.isPublic,
    links: (row) => row.pullRequest.closes.map(linkTo(RELATIONS.closes)),
    groups: {
      label: shared.label,
      plural: shared.plural,
      offered: input.repositories,
      of: (row) => [row.pullRequest.repository],
    },
    whoOf: (row) => row.pullRequest.author,
    follow: shared.follow,
    resolve: (id) =>
      github.pullRequest(id).pipe(
        Effect.mapError(unreachable),
        Effect.flatMap((found) =>
          found === null ? Effect.fail(missing(PULL_REQUEST_KIND, id)) : Effect.succeed(found),
        ),
      ),
    parse: shared.parse,
    workspaceFor: (row, workspaces) => workspaceFor(row.pullRequest, workspaces),
    refresh: () => sources.refresh,
    views: VIEWS.map(catalogViewOf),
    addedViews: views.changes.pipe(
      Stream.map((made) => made.map((one) => catalogViewOf(viewInfoOf(one.made)))),
    ),
    // The views list open pull requests only.
    viewsOf: (row) => {
      const pr = row.pullRequest
      if (pr.state !== "open") return []
      const fixed = viewOf(pr)
      return [...(fixed === null ? [] : [fixed]), ...idsOf(views, pr, stagesNow(row), me())]
    },
    addedFilters: filters.changes.pipe(
      Stream.map((made) => made.map((one) => filterInfoOf(one.made))),
    ),
    // Read on every pull request, open or not: a filter says nothing of where it shows.
    filtersOf: (row) => idsOf(filters, row.pullRequest, stagesNow(row), me()),
  })
}

/** The issue kind; `Start` works on it in a copy of its own, on a branch named by its number. */
export const issueKind = (input: KindInput): TargetKind<IssueRow> => {
  const { github, sources } = input
  const shared = sharedOf(input, "issue")
  return targetKind<IssueRow>({
    kind: ISSUE,
    store: {
      query: { kind: ISSUE, source: { name: "issues", key: SYNCED_KEY } },
      entityOf: issueRowOf,
    },
    label: M.text("kind.issue"),
    plural: M.text("kind.issues"),
    modelName: "issue",
    trust: "team",
    fields: {
      number: {
        type: "number",
        label: M.text("field.number"),
        description: "Number of the issue in its repository, e.g. 41.",
        trust: "own",
      },
      repository: {
        type: "string",
        label: M.text("field.repository"),
        description: "Full name of its repository, e.g. acme/api.",
        trust: "own",
      },
      state: {
        type: { choice: ["open", "closed"] },
        label: M.text("field.state"),
        description: "Whether it is open or closed.",
        trust: "own",
      },
      type: {
        type: "string",
        label: M.text("field.type"),
        description: "Its type (Bug, Feature…), or null.",
        trust: "team",
      },
      author: {
        type: "string",
        label: M.text("field.author"),
        description: "Login of its author.",
        trust: "team",
      },
      assignees: {
        type: { list: "string" },
        label: M.text("field.assignees"),
        description: "Logins of those it is assigned to.",
        trust: "team",
      },
      labels: {
        type: { list: "string" },
        label: M.text("field.labels"),
        description: "Its labels.",
        trust: "team",
      },
      milestone: {
        type: "string",
        label: M.text("field.milestone"),
        description: "Its milestone, or null.",
        trust: "team",
      },
      parent: {
        type: "string",
        label: M.text("field.parent"),
        description: "The issue it is part of, by reference, or null.",
        trust: "own",
      },
      blocked_by: {
        type: { list: "string" },
        label: M.text("field.blockedBy"),
        description: "The open issues it waits for, by reference.",
        trust: "own",
      },
      updated_at: {
        type: "date",
        label: M.text("field.updatedAt"),
        description: "When it last changed on GitHub.",
        trust: "own",
      },
      description: {
        type: "markdown",
        label: M.text("field.description"),
        description: "Its description, as its author wrote it.",
        trust: "team",
        read: (row) => Effect.succeed(row.description),
      },
      comments: {
        type: { list: "markdown" },
        label: M.text("field.comments"),
        description: "Its last comments, the oldest first, each with its author.",
        trust: "team",
        read: (row) =>
          github.wholeIssue(row, false).pipe(
            Effect.map(({ comments }) => comments.slice(-VALUE_LIMITS.list).map(commentMarkdown)),
            Effect.mapError(readFailed),
          ),
      },
    },
    stages: ISSUE_STAGES.map(({ id, tone }) => ({
      id,
      label: M.text(`issueStage.${id}`),
      rule: M.text(`issueStage.${id}.rule`),
      tone,
      empty: M.text(`issueStage.${id}.empty`),
    })),
    identify: ({ issue }) => ({
      id: issue.id,
      label: referenceOf(issue),
      title: issue.title,
      url: issue.url,
      href: issueRoute(issue),
      name: issueName(issue),
    }),
    values: ({ issue }) => ({
      number: issue.number,
      repository: issue.repository,
      state: issue.state,
      type: issue.type,
      author: issue.author.username,
      assignees: issue.assignees.map((one) => one.username),
      labels: issue.labels.map((one) => one.name),
      milestone: issue.milestone?.title ?? null,
      parent: issue.parent?.reference ?? null,
      blocked_by: issue.blockedBy.filter((one) => one.open).map((one) => one.reference),
      updated_at: issue.updatedAt,
    }),
    stagesOf: ({ issue }) => (issue.state === "open" ? [issueStageOf(issue)] : []),
    branchOf: ({ issue }) => issueName(issue),
    outside: ({ issue }) => issue.isPublic,
    links: ({ issue }) => [
      ...(issue.parent === null ? [] : [linkTo(RELATIONS.parent)(issue.parent)]),
      ...issue.blockedBy.map(linkTo(RELATIONS.blockedBy)),
    ],
    groups: {
      label: shared.label,
      plural: shared.plural,
      offered: input.repositories,
      of: ({ issue }) => [issue.repository],
    },
    whoOf: ({ issue }) => issue.assignees[0]?.username ?? null,
    follow: shared.follow,
    bindings: [
      {
        action: { kind: "session", name: "isolated" },
        binding: {
          inputs: { name: { from: "target", field: "name" } },
          recommendAt: ["todo"],
          placement: { _tag: "Isolated", name: "name", base: "base", branch: "target" },
          label: M.text("start.label"),
        },
      },
    ],
    resolve: (id) =>
      github.issue(id).pipe(
        Effect.mapError(unreachable),
        Effect.flatMap((found) =>
          found === null ? Effect.fail(missing(ISSUE_KIND, id)) : Effect.succeed(found),
        ),
      ),
    parse: shared.parse,
    workspaceFor: ({ issue }, workspaces) => workspaceFor(issue, workspaces),
    refresh: () => sources.refresh,
  })
}

/**
 * `github.read_pull_request`: a read, trust `team`, for a session alone (the code I write reads with
 * `get_pull_request`). The pull request as Markdown, and its parts typed beside it.
 */
export const readPullRequest = (github: GitHub["Service"]): OperationSpec<PullRequestRow> => {
  const registry = new CatalogRegistry()
  registry.register(GitHubMessages)
  return {
    id: READ_PULL_REQUEST,
    kind: PULL_REQUEST,
    label: M.text("operation.readPullRequest"),
    description:
      "Read a pull request: its description, why it cannot be merged yet, its failed checks, the issues it closes and its unresolved threads as Markdown, and, typed, its title, description, commit titles, head commit and threads.",
    inputs: [],
    outputs: [
      {
        name: "pull_request",
        type: "markdown",
        label: M.text("kind.pullRequest"),
        description: "The pull request as Markdown.",
        trust: "team",
      },
      {
        name: "title",
        type: "string",
        label: M.text("field.title"),
        description: "Its title, as its author wrote it.",
        trust: "team",
      },
      {
        name: "description",
        type: "markdown",
        label: M.text("field.description"),
        description: "Its description, as its author wrote it.",
        trust: "team",
      },
      {
        name: "commit_titles",
        type: { list: "string" },
        label: M.text("operation.read.commitTitles"),
        description: "The titles of its commits, newest first.",
        trust: "team",
      },
      {
        name: "sha",
        type: "string",
        label: M.text("field.sha"),
        description: "Its head commit.",
        trust: "own",
      },
      threadsOutput,
    ],
    effect: "read",
    trust: "team",
    run: (row) =>
      Effect.gen(function* () {
        const whole = yield* github.wholePullRequest(row, false)
        const { commits } = yield* github.commitsOf(row)
        const pr = whole.row.pullRequest
        return {
          pull_request: readForModel({
            pullRequest: pr,
            description: whole.row.description,
            discussions: whole.discussions,
            checks: whole.checks,
            missing: whyNotReady(pr).map((reason) => registry.render(reason, "en")),
          }),
          title: pr.title,
          description: whole.row.description,
          commit_titles: commits.slice(0, VALUE_LIMITS.list).map((one) => one.title),
          sha: pr.headSha,
          threads: threadValuesOf(whole.discussions),
        }
      }).pipe(Effect.mapError(readFailedOf)),
  }
}

/** `github.read_issue`: the issue and its last comments as Markdown, for a session alone. */
export const readIssue = (github: GitHub["Service"]): OperationSpec<IssueRow> => ({
  id: READ_ISSUE,
  kind: ISSUE,
  label: M.text("operation.readIssue"),
  description:
    "Read an issue as Markdown: its state, type, labels, assignees, milestone, parent, what blocks it, the pull requests that close it, its description and its last comments.",
  inputs: [],
  outputs: [
    {
      name: "issue",
      type: "markdown",
      label: M.text("kind.issue"),
      description: "The issue as Markdown.",
      trust: "team",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row) =>
    github.wholeIssue(row, false).pipe(
      Effect.map(({ row: { issue, description }, comments }) => ({
        issue: issueForModel({ issue, description, comments }),
      })),
      Effect.mapError(readFailedOf),
    ),
})

/**
 * Registers the two kinds, the operations for Claude and the functions of the code I write, for
 * as long as the plugin is loaded.
 */
export const registerKinds = (input: Omit<KindInput, "github" | "repositories">) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const github = yield* GitHub
    const settings = yield* PluginSettings
    const store = yield* Store
    const workspaces = yield* Workspaces
    // The repositories of what is copied, and those of my workspaces on this server.
    const repositories = Stream.zipLatestAll(
      store.watch({ kind: "repository" }),
      workspaces.changes,
    ).pipe(
      Stream.mapEffect(([rows, places]) =>
        Effect.map(input.origin, (url) => repositoryGroupsOf(rows, places, url)),
      ),
    )
    const kinds = { ...input, github, repositories }
    yield* catalog.registerTargetKind(pullRequestKind(kinds))
    yield* catalog.registerTargetKind(issueKind(kinds))

    const writesAllowed = Effect.map(
      Effect.provideService(readSettings, PluginSettings, settings),
      ({ allowWrites }) => allowWrites,
    )
    const review = postReview(github, writesAllowed)
    // What Claude may call in a session: the two reads, the review and the comments.
    yield* catalog.registerOperation(readPullRequest(github))
    yield* catalog.registerOperation(readIssue(github))
    yield* catalog.registerOperation(review)
    yield* catalog.registerOperation(postComment(github, writesAllowed, PULL_REQUEST))
    yield* catalog.registerOperation(postComment(github, writesAllowed, ISSUE))
    // What the code I write may call.
    for (const fn of [
      review,
      draftReview(github, writesAllowed),
      ...pullRequestFunctionsOf(github, writesAllowed),
    ]) {
      yield* catalog.registerFunction(fn)
    }
    for (const fn of issueFunctionsOf(github, writesAllowed)) {
      yield* catalog.registerFunction(fn)
    }
  })
