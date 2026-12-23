import {
  FieldReadFailed,
  type StageInfo,
  type TargetGroup,
  TargetMissing,
  TargetUnreachable,
  VALUE_LIMITS,
  type ViewInfo,
} from "@daive/sdk/contracts"
import {
  Catalog,
  filterInfoOf,
  type OperationSpec,
  PluginSettings,
  Store,
  type TargetKind,
  targetKind,
  Workspaces,
} from "@daive/sdk/server"
import { Effect, Stream, SubscriptionRef } from "effect"
import { GitLabMessages } from "../../messages.ts"
import {
  type GitLabFailed,
  type StageInfo as GitLabStageInfo,
  MERGE_REQUEST_KIND,
  PIPELINE_STATUSES,
} from "../../shared/model.ts"
import {
  mergeRequestRoute,
  originOf,
  parseMergeRequestUrl,
  parseReference,
  referenceOf,
} from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import { failedJobsMarkdown, threadMarkdown } from "../domain/markdown.ts"
import { type MergeRequestRow, mergeRequestRowOf } from "../domain/rows.ts"
import { type StageSettings, stageInfos, stagesOf, VIEWS, viewOf } from "../domain/stages.ts"
import { diffRefsValueOf, threadValuesOf } from "../domain/values.ts"
import { projectGroupsOf, workspaceFor } from "../domain/workspace.ts"
import { findMergeRequest, functionsOf, readFailedOf } from "./functions.ts"
import { GitLab } from "./gitlab.ts"
import { draftReview, postReview } from "./review.ts"
import { readSettings } from "./settings.ts"
import type { Sources } from "./sources.ts"
import { type Filters, idsOf, type Views, viewInfoOf } from "./views.ts"

/**
 * The merge request kind of the catalog and its read: a kind of the plugin's store (the core
 * publishes the synced rows itself), each target a merge request's row.
 */

/** The kind's name in the plugin; the core says `gitlab.merge_request`. */
export const MERGE_REQUEST = "merge_request"

/** `gitlab.read_merge_request`, by its name in the plugin. */
export const READ_MERGE_REQUEST = "read_merge_request"

/**
 * What a stage means to the kinds linked to a merge request: open while it is, ready to merge
 * once it is.
 */
const traitOf = (stage: GitLabStageInfo["id"]): NonNullable<StageInfo["trait"]> =>
  stage === "ready" ? "readyToMerge" : "open"

/** The plugin's stages as the catalog's: what a binding's `recommendAt` names. */
export const catalogStagesOf = (settings: StageSettings): ReadonlyArray<StageInfo> =>
  stageInfos(settings).map((stage) => ({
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

const unreachable = (failed: GitLabFailed) => new TargetUnreachable({ message: failed.message })

const readFailed = (failed: GitLabFailed) => new FieldReadFailed({ message: failed.message })

/** What the kind reads beside a merge request, kept current by `registerKinds`. */
export interface KindContext {
  /** The settings of the moment: the review label names the stages. */
  readonly settings: () => StageSettings
  /** My username, for `me` in the filters of my views. */
  readonly me: () => string | null
}

/** The merge request kind: its fields, stages, views and filters; its targets are rows. */
export const mergeRequestKind = (input: {
  readonly gitlab: GitLab["Service"]
  readonly sources: Sources
  readonly views: Views
  readonly filters: Filters
  readonly context: KindContext
  /** The address of the instance now, or `null` while it is not configured. */
  readonly origin: Effect.Effect<string | null>
  /** The projects a space may follow, by path, at once and then on every change. */
  readonly projects: Stream.Stream<ReadonlyArray<TargetGroup>>
}): TargetKind<MergeRequestRow> => {
  const { gitlab, sources, views, filters, context } = input
  const stagesNow = (row: MergeRequestRow) => stagesOf(row.mergeRequest, context.settings())
  return targetKind<MergeRequestRow>({
    kind: MERGE_REQUEST,
    // The synced merge requests: one opened by its reference is still resolved, for a launch from
    // its page.
    store: {
      query: { kind: MERGE_REQUEST, source: { name: "synced", key: SYNCED_KEY } },
      entityOf: mergeRequestRowOf,
    },
    label: GitLabMessages.text("kind.mergeRequest"),
    plural: GitLabMessages.text("kind.mergeRequests"),
    modelName: "merge request",
    // Titles are written by colleagues.
    trust: "team",
    fields: {
      iid: {
        type: "number",
        label: GitLabMessages.text("field.iid"),
        description: "Number of the merge request in its project, e.g. 42.",
        trust: "own",
      },
      project: {
        type: "string",
        label: GitLabMessages.text("field.project"),
        description: "Full path of its project, e.g. team/api.",
        trust: "own",
      },
      source_branch: {
        type: "branch",
        label: GitLabMessages.text("field.sourceBranch"),
        description: "Branch it merges from.",
        trust: "team",
      },
      target_branch: {
        type: "branch",
        label: GitLabMessages.text("field.targetBranch"),
        description: "Branch it merges into.",
        trust: "team",
      },
      default_branch: {
        type: "branch",
        label: GitLabMessages.text("field.defaultBranch"),
        description: "Default branch of its project, or null when GitLab does not say.",
        trust: "team",
      },
      author: {
        type: "string",
        label: GitLabMessages.text("field.author"),
        description: "Username of its author.",
        trust: "team",
      },
      labels: {
        type: { list: "string" },
        label: GitLabMessages.text("field.labels"),
        description: "Its labels.",
        trust: "team",
      },
      draft: {
        type: "boolean",
        label: GitLabMessages.text("field.draft"),
        description: "Whether it is a draft.",
        trust: "own",
      },
      has_conflicts: {
        type: "boolean",
        label: GitLabMessages.text("field.hasConflicts"),
        description: "Whether it conflicts with its target branch.",
        trust: "own",
      },
      approved: {
        type: "boolean",
        label: GitLabMessages.text("field.approved"),
        description: "Whether its approval rules are met.",
        trust: "own",
      },
      pipeline: {
        type: { choice: [...PIPELINE_STATUSES] },
        label: GitLabMessages.text("field.pipeline"),
        description: "Status of its head pipeline.",
        trust: "own",
      },
      pipeline_url: {
        type: "url",
        label: GitLabMessages.text("field.pipelineUrl"),
        description: "Link to its head pipeline, or null.",
        trust: "own",
      },
      pipeline_sha: {
        type: "string",
        label: GitLabMessages.text("field.pipelineSha"),
        description:
          "Commit its head pipeline ran on, or null: another one than its head commit is an old pipeline.",
        trust: "own",
      },
      unresolved_threads_count: {
        type: "number",
        label: GitLabMessages.text("field.threadsCount"),
        description: "Number of unresolved threads.",
        trust: "own",
      },
      updated_at: {
        type: "date",
        label: GitLabMessages.text("field.updatedAt"),
        description: "When it last changed on GitLab.",
        trust: "own",
      },
      description: {
        type: "markdown",
        label: GitLabMessages.text("field.description"),
        description: "Its description, as its author wrote it.",
        trust: "team",
        // The row keeps it: no read of GitLab.
        read: (row) => Effect.succeed(row.description),
      },
      unresolved_threads: {
        type: { list: "markdown" },
        label: GitLabMessages.text("field.threads"),
        description: "Each unresolved thread: its place (file:line), its author and its notes.",
        trust: "team",
        read: (row) =>
          gitlab.discussionsOf(row).pipe(
            Effect.map((discussions) =>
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
        label: GitLabMessages.text("field.failedJobs"),
        description:
          "Names and stages of the failed jobs of its head pipeline, with links; no logs.",
        trust: "team",
        read: (row) =>
          gitlab.pipelineOf(row).pipe(
            Effect.map((found) =>
              found.pipeline === null
                ? "No pipeline."
                : found.readable
                  ? failedJobsMarkdown(found.jobs)
                  : "The token may not read the jobs of this pipeline.",
            ),
            Effect.mapError(readFailed),
          ),
      },
    },
    // Read whenever the catalog lists the kinds: the rules name the review label as it is now.
    get stages() {
      return catalogStagesOf(context.settings())
    },
    identify: (row) => ({
      id: row.mergeRequest.id,
      label: referenceOf(row.mergeRequest),
      title: row.mergeRequest.title,
      url: row.mergeRequest.url,
      href: mergeRequestRoute(row.mergeRequest),
      // Default names are keys, never titles.
      name: row.mergeRequest.sourceBranch,
    }),
    values: ({ mergeRequest: mr }) => ({
      iid: mr.iid,
      project: mr.project,
      source_branch: mr.sourceBranch,
      target_branch: mr.targetBranch,
      default_branch: mr.defaultBranch,
      author: mr.author,
      labels: [...mr.labels],
      draft: mr.draft,
      has_conflicts: mr.hasConflicts,
      approved: mr.approved,
      pipeline: mr.pipeline,
      pipeline_url: mr.pipelineUrl,
      pipeline_sha: mr.pipelineSha,
      unresolved_threads_count: mr.unresolvedThreads,
      updated_at: mr.updatedAt,
    }),
    // A closed or merged one is at no stage: nothing is next.
    stagesOf: (row) => (row.mergeRequest.state === "opened" ? stagesNow(row) : []),
    branchOf: (row) => row.mergeRequest.sourceBranch,
    groups: {
      label: GitLabMessages.text("field.project"),
      plural: GitLabMessages.text("kind.projects"),
      offered: input.projects,
      of: (row) => [row.mergeRequest.project],
    },
    whoOf: (row) => row.mergeRequest.author,
    follow: ({ groups, targets }) =>
      Effect.gen(function* () {
        const found = yield* Effect.forEach(
          targets,
          ({ id, label }) => {
            const named = label === null ? null : parseReference(label)
            return named === null
              ? Effect.map(
                  Effect.orElseSucceed(gitlab.entity(id), () => null),
                  (row) =>
                    row === null
                      ? null
                      : { project: row.mergeRequest.project, iid: row.mergeRequest.iid },
                )
              : Effect.succeed(named)
          },
          { concurrency: 4 },
        )
        yield* sources.ask({
          projects: groups,
          mergeRequests: found.filter((one) => one !== null),
        })
      }),
    resolve: (id) =>
      gitlab.entity(id).pipe(
        Effect.mapError(unreachable),
        Effect.flatMap((found) =>
          found === null
            ? Effect.fail(
                new TargetMissing({
                  ref: { kind: MERGE_REQUEST_KIND, id },
                  message: GitLabMessages.text("kind.missing"),
                }),
              )
            : Effect.succeed(found),
        ),
      ),
    parse: (text, from) =>
      Effect.gen(function* () {
        const origin = yield* input.origin
        if (origin === null) return null
        const ref = parseReference(text) ?? parseMergeRequestUrl(text, originOf(origin))
        if (ref === null) return null
        const ask = { project: ref.project, iid: ref.iid }
        // A guess is anybody's word: it has nothing read nor followed.
        const id = yield* from?.guessed === true
          ? gitlab.heldIdOf(ask)
          : gitlab.idOf(ask).pipe(Effect.mapError(unreachable))
        return id === null ? null : { kind: MERGE_REQUEST_KIND, id }
      }),
    workspaceFor: (row, workspaces) => workspaceFor(row.mergeRequest, workspaces),
    refresh: () => sources.refresh,
    views: VIEWS.map(catalogViewOf),
    addedViews: views.changes.pipe(
      Stream.map((made) => made.map((one) => catalogViewOf(viewInfoOf(one.made)))),
    ),
    // The views list open merge requests only.
    viewsOf: (row) => {
      const mr = row.mergeRequest
      if (mr.state !== "opened") return []
      const fixed = viewOf(mr)
      return [...(fixed === null ? [] : [fixed]), ...idsOf(views, mr, stagesNow(row), context.me())]
    },
    addedFilters: filters.changes.pipe(
      Stream.map((made) => made.map((one) => filterInfoOf(one.made))),
    ),
    // Read on every merge request, open or not: a filter says nothing of where it shows.
    filtersOf: (row) => idsOf(filters, row.mergeRequest, stagesNow(row), context.me()),
  })
}

/**
 * `gitlab.read_merge_request`: a read, trust `team`, for a session alone (the code I write reads with
 * `get_merge_request`). The merge request as Markdown, and its parts typed beside it.
 */
export const readMergeRequest = (gitlab: GitLab["Service"]): OperationSpec<MergeRequestRow> => ({
  id: READ_MERGE_REQUEST,
  kind: MERGE_REQUEST,
  label: GitLabMessages.text("operation.read"),
  description:
    "Read a merge request: its description, pipeline, failed jobs and unresolved threads as Markdown, and, typed, its title, description, commit titles, threads and diff refs.",
  inputs: [],
  outputs: [
    {
      name: "merge_request",
      type: "markdown",
      label: GitLabMessages.text("operation.read.output"),
      description: "The merge request as Markdown.",
      trust: "team",
    },
    {
      name: "title",
      type: "string",
      label: GitLabMessages.text("operation.read.title"),
      description: "Its title, as its author wrote it.",
      trust: "team",
    },
    {
      name: "description",
      type: "markdown",
      label: GitLabMessages.text("operation.read.description"),
      description: "Its description, as its author wrote it.",
      trust: "team",
    },
    {
      name: "commit_titles",
      type: { list: "string" },
      label: GitLabMessages.text("operation.read.commitTitles"),
      description: "The titles of its commits, newest first.",
      trust: "team",
    },
    {
      name: "threads",
      type: {
        list: {
          record: {
            id: "string",
            body: "markdown",
            author: "string",
            file: "path",
            line: "number",
            resolved: "boolean",
            replies: { list: "markdown" },
            url: "url",
          },
          required: ["id", "body", "resolved"],
        },
      },
      label: GitLabMessages.text("operation.read.threads"),
      description:
        "Its threads and comments, resolved or not, in GitLab's order: each by its first note (body, author's username, file and line on the diff, or none on the merge request), the other notes in replies (`@author: body`), and its link. A comment on its own is never resolved.",
      trust: "team",
    },
    {
      name: "diff_refs",
      type: {
        record: { base_sha: "string", start_sha: "string", head_sha: "string" },
        required: ["base_sha", "start_sha", "head_sha"],
      },
      label: GitLabMessages.text("operation.read.diffRefs"),
      description:
        "The SHAs of its diff, which a comment on a line is positioned against; null while GitLab computes the diff.",
      required: false,
      trust: "own",
    },
  ],
  effect: "read",
  trust: "team",
  run: (row) =>
    gitlab.forOperation(row).pipe(
      Effect.map((found) => ({
        merge_request: found.markdown,
        title: row.mergeRequest.title,
        description: row.description,
        commit_titles: found.commitTitles.slice(0, VALUE_LIMITS.list),
        threads: threadValuesOf(found.discussions),
        diff_refs: diffRefsValueOf(found.diffRefs),
      })),
      Effect.mapError(readFailedOf),
    ),
})

/**
 * Registers the merge request kind, its two operations and the functions of the code I write, for
 * as long as the plugin is loaded; the settings and my username they read are kept current here.
 */
export const registerKind = (input: {
  readonly sources: Sources
  readonly views: Views
  readonly filters: Filters
  readonly origin: Effect.Effect<string | null>
}) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const gitlab = yield* GitLab
    const settings = yield* PluginSettings
    const withSettings = Effect.provideService(PluginSettings, settings)
    let now: StageSettings = yield* withSettings(readSettings)
    yield* settings.changes.pipe(
      Stream.runForEach(() =>
        withSettings(readSettings).pipe(
          Effect.tap((read) =>
            Effect.sync(() => {
              now = read
            }),
          ),
        ),
      ),
      Effect.forkScoped,
    )
    const context: KindContext = {
      settings: () => now,
      me: () => SubscriptionRef.getUnsafe(input.sources.me),
    }
    const store = yield* Store
    const workspaces = yield* Workspaces
    // The projects of what is synced, and those of my workspaces on this instance.
    const projects = Stream.zipLatestAll(store.watch({ kind: "project" }), workspaces.changes).pipe(
      Stream.mapEffect(([rows, places]) =>
        Effect.map(input.origin, (url) => projectGroupsOf(rows, places, url)),
      ),
    )
    yield* catalog.registerTargetKind(mergeRequestKind({ gitlab, context, projects, ...input }))
    const writesAllowed = withSettings(readSettings).pipe(
      Effect.map((settings) => settings.allowWrites),
    )
    const review = postReview(gitlab, writesAllowed)
    // What Claude may call in a session: the read and the review.
    yield* catalog.registerOperation(readMergeRequest(gitlab))
    yield* catalog.registerOperation(review)
    // What the code I write may call: the review too, and the functions (`get_merge_request` reads).
    yield* catalog.registerFunction(findMergeRequest(gitlab))
    for (const fn of [
      review,
      draftReview(gitlab, writesAllowed),
      ...functionsOf(gitlab, writesAllowed),
    ]) {
      yield* catalog.registerFunction(fn)
    }
  })
