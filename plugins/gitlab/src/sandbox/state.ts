import { Schema } from "effect"

/**
 * The fake GitLab's world: projects, people and merge requests, kept by the sandbox's `FakeStore`
 * under `fakes/gitlab/world.json`. Everything is made up: no real instance, person or token.
 */

export const FakeNote = Schema.Struct({
  id: Schema.Number,
  author: Schema.String,
  body: Schema.String,
  resolvable: Schema.Boolean,
  resolved: Schema.Boolean,
  createdAt: Schema.String,
  path: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
  /** Written by GitLab itself (a push, a label). */
  system: Schema.optionalKey(Schema.Boolean),
  internal: Schema.optionalKey(Schema.Boolean),
  updatedAt: Schema.optionalKey(Schema.String),
  /** Who resolved its thread. */
  resolvedBy: Schema.optionalKey(Schema.String),
  /** On a removed (or unchanged) line: its number in the old version. */
  oldLine: Schema.optionalKey(Schema.NullOr(Schema.Number)),
})
export type FakeNote = typeof FakeNote.Type

export const FakeDiscussion = Schema.Struct({ id: Schema.String, notes: Schema.Array(FakeNote) })
export type FakeDiscussion = typeof FakeDiscussion.Type

export const FakeJob = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  stage: Schema.String,
  status: Schema.String,
  allowFailure: Schema.Boolean,
  duration: Schema.optionalKey(Schema.Number),
  failureReason: Schema.optionalKey(Schema.String),
  /** On a trigger job alone: the child pipeline it started, `null` until it did. */
  child: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        id: Schema.Number,
        status: Schema.String,
        jobs: Schema.Array(
          Schema.Struct({
            id: Schema.Number,
            name: Schema.String,
            stage: Schema.String,
            status: Schema.String,
          }),
        ),
      }),
    ),
  ),
})
export type FakeJob = typeof FakeJob.Type

/** An approval rule: `required` approvals among `eligible`. */
export const FakeApprovalRule = Schema.Struct({
  name: Schema.String,
  required: Schema.Number,
  eligible: Schema.Array(Schema.String),
})
export type FakeApprovalRule = typeof FakeApprovalRule.Type

/** A draft note of my review on a merge request, at its place on the diff or on the whole. */
export const FakeDraftNote = Schema.Struct({
  id: Schema.Number,
  author: Schema.String,
  note: Schema.String,
  path: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
})
export type FakeDraftNote = typeof FakeDraftNote.Type

/** A job of a project's pipelines, before it runs. */
export const FakeJobSpec = Schema.Struct({ name: Schema.String, stage: Schema.String })
export type FakeJobSpec = typeof FakeJobSpec.Type

export const FakeMergeRequest = Schema.Struct({
  id: Schema.Number,
  iid: Schema.Number,
  projectId: Schema.Number,
  title: Schema.String,
  description: Schema.String,
  state: Schema.Literals(["opened", "merged", "closed"]),
  sourceBranch: Schema.String,
  targetBranch: Schema.String,
  author: Schema.String,
  assignees: Schema.Array(Schema.String),
  reviewers: Schema.Array(Schema.String),
  labels: Schema.Array(Schema.String),
  draft: Schema.Boolean,
  hasConflicts: Schema.Boolean,
  pipeline: Schema.NullOr(
    Schema.Struct({ id: Schema.Number, status: Schema.String, sha: Schema.String }),
  ),
  jobs: Schema.Array(FakeJob),
  approvalsRequired: Schema.Number,
  approvedBy: Schema.Array(Schema.String),
  discussions: Schema.Array(FakeDiscussion),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  /** What each reviewer did (`/reviewers`); `unreviewed` without. */
  reviewStates: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** Files changed. */
  changes: Schema.optionalKey(Schema.Number),
  /** The paths of the files its diff changes, in order: `src/file-<n>.js` without. */
  paths: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Lines its diff adds and deletes, spread over its files. */
  lines: Schema.optionalKey(Schema.Struct({ additions: Schema.Number, deletions: Schema.Number })),
  /**
   * Its approval rules; its project's without, else one rule of `approvalsRequired` among its
   * reviewers.
   */
  approvalRules: Schema.optionalKey(Schema.Array(FakeApprovalRule)),
  commits: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        sha: Schema.String,
        title: Schema.String,
        author: Schema.String,
        at: Schema.String,
      }),
    ),
  ),
  milestone: Schema.optionalKey(Schema.Struct({ title: Schema.String, dueDate: Schema.String })),
  /** The draft notes of my review, which I publish myself: shown in no discussion. */
  drafts: Schema.optionalKey(Schema.Array(FakeDraftNote)),
  squash: Schema.optionalKey(Schema.Boolean),
  removeSourceBranch: Schema.optionalKey(Schema.Boolean),
  divergedCommits: Schema.optionalKey(Schema.Number),
})
export type FakeMergeRequest = typeof FakeMergeRequest.Type
/** A made-up SHA, 40 hex characters, the same for the same seed. */
export const shaOf = (seed: string): string => {
  let hash = 2166136261
  let out = ""
  for (let round = 0; out.length < 40; round++) {
    for (const char of `${seed}:${round}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
    out += (hash >>> 0).toString(16).padStart(8, "0")
  }
  return out.slice(0, 40)
}

/**
 * The head commit of `mr`, its newest (made up when it has none): what its diff ends on, and what
 * a new head pipeline runs on.
 */
export const headShaOf = (mr: FakeMergeRequest): string =>
  mr.commits?.[0]?.sha ?? shaOf(`${mr.id}:head`)

export const FakeWorld = Schema.Struct({
  version: Schema.Literal(1),
  /** GitLab does not answer (503) while true: the cue `gitlab-down`. */
  down: Schema.Boolean,
  me: Schema.String,
  /** The only token it accepts. */
  token: Schema.String,
  scopes: Schema.Array(Schema.String),
  expiresAt: Schema.NullOr(Schema.String),
  users: Schema.Record(Schema.String, Schema.String),
  /** The labels every project has, by name, with their colors (`#rrggbb`). */
  labelColors: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** A merge request keeps one reviewer, as on GitLab's Free tier: the first it is given. */
  singleReviewer: Schema.optionalKey(Schema.Boolean),
  projects: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      path: Schema.String,
      /** `main` when absent. */
      defaultBranch: Schema.optionalKey(Schema.String),
      /** The jobs of its pipelines, in the order of their stages: `lint` and `unit` when absent. */
      jobs: Schema.optionalKey(Schema.Array(FakeJobSpec)),
      /** The approval rules of its merge requests that have none of their own. */
      approvalRules: Schema.optionalKey(Schema.Array(FakeApprovalRule)),
    }),
  ),
  mergeRequests: Schema.Array(FakeMergeRequest),
  /** The next id to give a pipeline, a job or a note. */
  nextId: Schema.Number,
})
export type FakeWorld = typeof FakeWorld.Type

/** The key of the world in the `FakeStore`. */
export const WORLD_KEY = "world"
