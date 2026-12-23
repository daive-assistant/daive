import type { Check, ChecksStatus, PullRequestChecks } from "../../shared/model.ts"
import type { AnsweredCheck, RestJobs, RestStatus } from "./answers.ts"
import { linkOfCheck } from "./links.ts"

/**
 * The checks of a commit: what each says, and what they say together. A required check holds a pull
 * request back; when the branch asks for none, every check does; an optional one that fails is told,
 * and holds nothing. Pure.
 */

/** A check run's status and conclusion, or a job's (REST writes them in lower case). */
const statusOfRun = (status: string, conclusion: string | null): Check["status"] => {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      break
    case "IN_PROGRESS":
      return "running"
    default:
      return "pending"
  }
  switch ((conclusion ?? "").toUpperCase()) {
    case "SUCCESS":
      return "success"
    case "NEUTRAL":
      return "neutral"
    case "SKIPPED":
      return "skipped"
    case "CANCELLED":
      return "canceled"
    default:
      // FAILURE, TIMED_OUT, ACTION_REQUIRED, STARTUP_FAILURE, STALE: it did not pass.
      return "failed"
  }
}

/** A commit status's state. */
const statusOfContext = (state: string): Check["status"] => {
  switch (state.toUpperCase()) {
    case "SUCCESS":
      return "success"
    case "PENDING":
    case "EXPECTED":
      return "pending"
    default:
      return "failed"
  }
}

export const checkOf = (check: AnsweredCheck): Check =>
  check.__typename === "CheckRun"
    ? {
        id: check.id,
        name: check.name,
        group: check.checkSuite?.workflowRun?.workflow.name ?? check.checkSuite?.app?.name ?? null,
        status: statusOfRun(check.status, check.conclusion),
        required: check.isRequired ?? false,
        url: linkOfCheck(check.detailsUrl),
        runId: check.checkSuite?.workflowRun?.databaseId ?? null,
        description: null,
        startedAt: check.startedAt,
        completedAt: check.completedAt,
      }
    : {
        id: check.id,
        name: check.context,
        group: null,
        status: statusOfContext(check.state),
        required: check.isRequired ?? false,
        url: linkOfCheck(check.targetUrl),
        runId: null,
        description: check.description,
        startedAt: null,
        completedAt: statusOfContext(check.state) === "pending" ? null : check.createdAt,
      }

/** The checks of a token that reads none: the jobs of GitHub Actions, and the commit's statuses. */
export const checksByRest = (
  runs: ReadonlyArray<{
    readonly id: number
    readonly name: string | null
    readonly jobs: (typeof RestJobs.Type)["jobs"]
  }>,
  status: (typeof RestStatus.Type)["statuses"],
): ReadonlyArray<Check> => [
  ...runs.flatMap((run) =>
    run.jobs.map(
      (job): Check => ({
        id: `job:${job.id}`,
        name: job.name,
        group: run.name,
        status: statusOfRun(job.status, job.conclusion),
        // REST does not say which the branch asks for.
        required: false,
        url: linkOfCheck(job.html_url),
        runId: run.id,
        description: null,
        startedAt: job.started_at ?? null,
        completedAt: job.completed_at ?? null,
      }),
    ),
  ),
  ...status.map(
    (one): Check => ({
      id: `status:${one.id}`,
      name: one.context,
      group: null,
      status: statusOfContext(one.state),
      required: false,
      url: linkOfCheck(one.target_url),
      runId: null,
      description: one.description ?? null,
      startedAt: null,
      completedAt: statusOfContext(one.state) === "pending" ? null : one.created_at,
    }),
  ),
]

/** A check that did not pass: one canceled neither passed nor will by itself. */
const isFailed = (check: Check) => check.status === "failed" || check.status === "canceled"
const isGoing = (check: Check) => check.status === "running" || check.status === "pending"

/** Those that count: the required ones, or all of them when none is. */
const countingOf = (checks: ReadonlyArray<Check>): ReadonlyArray<Check> => {
  const required = checks.filter((check) => check.required)
  return required.length > 0 ? required : checks
}

/** What the checks of a commit say of its pull request. */
export interface ChecksSummary {
  readonly checks: ChecksStatus
  readonly failedChecks: ReadonlyArray<string>
  readonly optionalFailed: number
  readonly awaitedChecks: ReadonlyArray<string>
  /** When the last of those that count ended: what tells a run from the next one. */
  readonly checksAt: string | null
}

export const summaryOfChecks = (checks: ReadonlyArray<Check>): ChecksSummary => {
  const counting = countingOf(checks)
  const failed = counting.filter(isFailed)
  const going = counting.filter(isGoing)
  const ended = counting.flatMap((check) =>
    check.completedAt === null || isGoing(check) ? [] : [check.completedAt],
  )
  return {
    checks:
      failed.length > 0
        ? "failed"
        : going.length > 0
          ? "running"
          : counting.length > 0
            ? "success"
            : "none",
    failedChecks: failed.map((check) => check.name),
    optionalFailed: checks.filter((check) => !counting.includes(check) && isFailed(check)).length,
    awaitedChecks: going.map((check) => check.name),
    checksAt: ended.toSorted().at(-1) ?? null,
  }
}

const RANK: Readonly<Record<Check["status"], number>> = {
  failed: 0,
  canceled: 1,
  running: 2,
  pending: 3,
  success: 4,
  neutral: 5,
  skipped: 6,
}

/** The checks as the tab lists them: those that failed first, the required before the others. */
export const checksOf = (input: {
  readonly sha: string
  readonly checks: ReadonlyArray<Check>
  readonly total: number
  readonly partial: boolean
}): PullRequestChecks => ({
  sha: input.sha,
  status: summaryOfChecks(input.checks).checks,
  checks: [...input.checks].sort(
    (a, b) =>
      RANK[a.status] - RANK[b.status] ||
      Number(b.required) - Number(a.required) ||
      a.name.localeCompare(b.name),
  ),
  total: Math.max(input.total, input.checks.length),
  partial: input.partial,
})

/** The checks that failed, the required ones first: what an agent fixes. */
export const failedOf = (checks: PullRequestChecks): ReadonlyArray<Check> =>
  checks.checks.filter(isFailed)
