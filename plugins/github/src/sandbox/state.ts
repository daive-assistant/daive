import { Schema } from "effect"

/**
 * The fake GitHub's world: repositories, people, pull requests and issues, kept by the sandbox's
 * `FakeStore` under `fakes/github/world.json`. Everything is made up: no real person or token.
 */

const Text = Schema.String
const Maybe = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema)
const Texts = Schema.Array(Text)

export const FakeNote = Schema.Struct({
  id: Schema.Number,
  author: Text,
  body: Text,
  at: Text,
})
export type FakeNote = typeof FakeNote.Type

/** A thread of a review, on a line of the diff. */
export const FakeThread = Schema.Struct({
  id: Text,
  path: Text,
  line: Schema.Number,
  resolvedBy: Maybe(Text),
  outdated: Schema.optionalKey(Schema.Boolean),
  /** Of a review not sent yet: only its author sees it. */
  pending: Schema.optionalKey(Schema.Boolean),
  notes: Schema.Array(FakeNote),
})
export type FakeThread = typeof FakeThread.Type

export const FakeReview = Schema.Struct({
  id: Schema.Number,
  author: Text,
  state: Schema.Literals(["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED", "PENDING"]),
  body: Text,
  at: Text,
})
export type FakeReview = typeof FakeReview.Type

export const FakeCheck = Schema.Struct({
  name: Text,
  /** The workflow of GitHub Actions it is a job of; `null`: a status another app posted. */
  workflow: Maybe(Text),
  status: Schema.Literals(["success", "failure", "running", "queued", "skipped"]),
  required: Schema.Boolean,
  startedAt: Text,
  endedAt: Maybe(Text),
})
export type FakeCheck = typeof FakeCheck.Type

/** What an issue and a pull request share: their number, their texts, their people. */
const item = {
  repository: Text,
  number: Schema.Number,
  title: Text,
  body: Text,
  author: Text,
  assignees: Texts,
  labels: Texts,
  milestone: Maybe(Text),
  comments: Schema.Array(FakeNote),
  createdAt: Text,
  updatedAt: Text,
  closedAt: Maybe(Text),
}

export const FakePull = Schema.Struct({
  ...item,
  state: Schema.Literals(["OPEN", "MERGED", "CLOSED"]),
  draft: Schema.Boolean,
  conflicts: Schema.Boolean,
  fork: Schema.Boolean,
  branch: Text,
  base: Text,
  /** Whose review is awaited: logins, and teams as `org/team`. */
  requested: Texts,
  reviews: Schema.Array(FakeReview),
  threads: Schema.Array(FakeThread),
  /** Its checks, on its last commit; the run of GitHub Actions its jobs are of. */
  checks: Schema.Array(FakeCheck),
  runId: Schema.Number,
  /** The newest first. */
  commits: Schema.Array(Schema.Struct({ sha: Text, title: Text, author: Text, at: Text })),
  files: Schema.Array(
    Schema.Struct({ path: Text, additions: Schema.Number, deletions: Schema.Number }),
  ),
  /** The issues it closes once merged (`acme/api#41`). */
  closes: Texts,
  mergedBy: Maybe(Text),
})
export type FakePull = typeof FakePull.Type

export const FakeIssue = Schema.Struct({
  ...item,
  state: Schema.Literals(["OPEN", "CLOSED"]),
  reason: Maybe(Schema.Literals(["COMPLETED", "NOT_PLANNED", "DUPLICATE", "REOPENED"])),
  type: Maybe(Text),
  /** Other issues, by reference. */
  parent: Maybe(Text),
  blockedBy: Texts,
})
export type FakeIssue = typeof FakeIssue.Type

export const FakeWorld = Schema.Struct({
  version: Schema.Literal(1),
  /** GitHub does not answer (503) while true: the cue `github-down`. */
  down: Schema.Boolean,
  /** The points left of the hour, and when it starts again (epoch milliseconds). */
  points: Schema.Struct({ left: Schema.Number, resetAt: Schema.Number }),
  me: Text,
  /** The only token it accepts. */
  token: Text,
  /** A fine-grained token: it says no scope, and reads no check. */
  fineGrained: Schema.Boolean,
  /** A server that does not know the newer fields of an issue. */
  older: Schema.Boolean,
  expiresAt: Text,
  users: Schema.Record(Text, Text),
  /** The members of each team, by `org/team`. */
  teams: Schema.Record(Text, Texts),
  /** The labels every repository has, by name, with their colors (no `#`, as GitHub gives them). */
  labels: Schema.Record(Text, Text),
  repositories: Schema.Array(
    Schema.Struct({
      name: Text,
      private: Schema.Boolean,
      defaultBranch: Text,
      /** The approvals its default branch asks for; 0: none. */
      approvals: Schema.Number,
      /** Its organization has not approved the token: what a search finds there is refused. */
      refused: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  pulls: Schema.Array(FakePull),
  issues: Schema.Array(FakeIssue),
  /** The next id to give a comment, a review or a run. */
  nextId: Schema.Number,
})
export type FakeWorld = typeof FakeWorld.Type

/** The key of the world in the `FakeStore`. */
export const WORLD_KEY = "world"

/** GitHub's points an hour. */
export const POINTS_AN_HOUR = 5000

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

/** The head commit of a pull request, its newest. */
export const headOf = (pull: FakePull): string =>
  pull.commits[0]?.sha ?? shaOf(`${pull.repository}#${pull.number}`)

const slug = (repository: string) => repository.replace("/", "-")

/** The global ids GitHub gives. */
export const pullIdOf = (pull: Pick<FakePull, "repository" | "number">): string =>
  `PR_${slug(pull.repository)}_${pull.number}`
export const issueIdOf = (issue: Pick<FakeIssue, "repository" | "number">): string =>
  `I_${slug(issue.repository)}_${issue.number}`
export const repositoryIdOf = (repository: string): string => `R_${slug(repository)}`
