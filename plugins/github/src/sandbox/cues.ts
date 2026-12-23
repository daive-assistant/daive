import { parseReference, referenceOf } from "../shared/reference.ts"
import type { FakeCheck, FakeIssue, FakePull, FakeReview, FakeWorld } from "./state.ts"
import { POINTS_AN_HOUR, shaOf } from "./state.ts"
import { API, BRANCHES, check, HOUR, issueOf, pullOf } from "./world.ts"

/**
 * What the cues do to the fake GitHub's world (pure): they move a pull request, `acme/api#42` unless
 * they name another, an issue, or GitHub itself (its hourly limit, whether it answers). Without
 * arguments, each does what it always does.
 */

/** The pull request the cues move when they name none. */
export const CUE_REFERENCE = "acme/api#42"
/** The one `thread-replied` moves: mine, Bob's threads open on it. */
export const REPLY_REFERENCE = "acme/api#36"
/** The one `review-requested` opens without arguments. */
export const REVIEW_REFERENCE = "acme/api#57"
/** The issue `issue-assigned` opens, and the one `issue-closed` closes. */
export const ASSIGNED_REFERENCE = "acme/api#60"
export const CLOSED_REFERENCE = "acme/api#47"

/** What most cues may say: which pull request. */
export interface On {
  readonly reference?: string | undefined
}

const isAt = (reference: string) => {
  const ref = parseReference(reference)
  return (one: { readonly repository: string; readonly number: number }) =>
    ref !== null &&
    one.number === ref.number &&
    one.repository.toLowerCase() === ref.repository.toLowerCase()
}

/** The pull request `reference` changed by `change` (given the next id), stamped `now`. */
const touch = (
  world: FakeWorld,
  now: number,
  reference: string,
  change: (pull: FakePull, at: string, id: number) => Partial<FakePull>,
): FakeWorld => {
  const at = new Date(now).toISOString()
  const is = isAt(reference)
  return {
    ...world,
    nextId: world.nextId + 20,
    pulls: world.pulls.map((pull) =>
      is(pull) ? { ...pull, updatedAt: at, ...change(pull, at, world.nextId) } : pull,
    ),
  }
}

const isKnown = (world: FakeWorld, login: string) => world.users[login] !== undefined

/** The jobs a pull request runs when it had none. */
const JOBS: ReadonlyArray<Pick<FakeCheck, "name" | "workflow" | "required">> = [
  { name: "e2e", workflow: "CI", required: true },
  { name: "lint", workflow: "CI", required: true },
  { name: "unit", workflow: "CI", required: true },
]

/** The checks of `pull` run again at `at`, each ending as `statusOf` says. */
const rerun = (
  pull: FakePull,
  at: string,
  statusOf: (name: string) => FakeCheck["status"],
  more: ReadonlyArray<Pick<FakeCheck, "name" | "workflow" | "required">> = [],
): ReadonlyArray<FakeCheck> => {
  const held = pull.checks.length > 0 ? pull.checks : JOBS
  const added = more.filter((one) => !held.some(({ name }) => name === one.name))
  return [...held, ...added].map(({ name, workflow, required }) =>
    check(name, statusOf(name), at, { workflow, required }),
  )
}

/** A required check (`e2e` by default) fails, the others pass. */
export const checksFail = (
  world: FakeWorld,
  now: number,
  args: On & { readonly check?: string | undefined } = {},
): FakeWorld => {
  const failing = args.check ?? "e2e"
  return touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at) => ({
    checks: rerun(pull, at, (name) => (name === failing ? "failure" : "success"), [
      { name: failing, workflow: "CI", required: true },
    ]),
  }))
}

export const checksPass = (world: FakeWorld, now: number, args: On = {}): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at) => ({
    checks: rerun(pull, at, () => "success"),
  }))

/** They all start again. No event: checks under way are not news. */
export const checksRun = (world: FakeWorld, now: number, args: On = {}): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at) => ({
    checks: rerun(pull, at, () => "running"),
  }))

/** Every check passes but `size`, which the branch does not ask for: it holds nothing back. */
export const optionalCheckFails = (world: FakeWorld, now: number, args: On = {}): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at) => ({
    checks: [
      ...rerun(pull, at, () => "success").filter((one) => one.name !== "size"),
      check("size", "failure", at, { required: false, workflow: null }),
    ],
  }))

export const conflicts = (world: FakeWorld, now: number, args: On = {}): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, () => ({ conflicts: true }))

/** `by` reviews it: their verdict, and nobody waits for them any more. */
const reviewed = (
  world: FakeWorld,
  now: number,
  reference: string,
  by: string,
  state: FakeReview["state"],
  body = "",
): FakeWorld =>
  isKnown(world, by)
    ? touch(world, now, reference, (pull, at, id) => ({
        reviews: [...pull.reviews, { id, author: by, state, body, at }],
        requested: pull.requested.filter((one) => one !== by),
      }))
    : world

/** Someone (Alice unless said otherwise) approves it. */
export const approved = (
  world: FakeWorld,
  now: number,
  args: On & { readonly by?: string | undefined } = {},
): FakeWorld =>
  reviewed(world, now, args.reference ?? CUE_REFERENCE, args.by ?? "alice", "APPROVED")

export const changesRequested = (world: FakeWorld, now: number, args: On = {}): FakeWorld =>
  reviewed(
    world,
    now,
    args.reference ?? CUE_REFERENCE,
    "bob",
    "CHANGES_REQUESTED",
    "The redirect should be checked first.",
  )

/** Merged on GitHub by Alice, the issues it closes closed with it. */
export const merged = (world: FakeWorld, now: number, args: On = {}): FakeWorld => {
  const is = isAt(args.reference ?? CUE_REFERENCE)
  const closes = world.pulls.find(is)?.closes ?? []
  const at = new Date(now).toISOString()
  const next = touch(world, now, args.reference ?? CUE_REFERENCE, () => ({
    state: "MERGED",
    mergedBy: "alice",
    closedAt: at,
  }))
  return {
    ...next,
    issues: next.issues.map((issue) =>
      closes.includes(referenceOf(issue)) && issue.state === "OPEN" ? closedOf(issue, at) : issue,
    ),
  }
}

const closedOf = (issue: FakeIssue, at: string): FakeIssue => ({
  ...issue,
  state: "CLOSED",
  reason: "COMPLETED",
  closedAt: at,
  updatedAt: at,
})

/** What `review-requested` may say of the pull request it opens; the rest is made up. */
export interface ReviewRequest {
  readonly title?: string | undefined
  /** `acme/api` by default; one the world does not have changes nothing. */
  readonly repository?: string | undefined
  /** One of the world's people, not me; `alice` by default. */
  readonly author?: string | undefined
  /** 57 by default; a number already taken changes nothing. */
  readonly number?: number | undefined
  readonly branch?: string | undefined
  readonly description?: string | undefined
}

/** Someone opens a pull request, its checks green, and asks me for a review. */
export const reviewRequested = (
  world: FakeWorld,
  now: number,
  args: ReviewRequest = {},
): FakeWorld => {
  const at = new Date(now).toISOString()
  const named = args.repository ?? API
  const repository = world.repositories.find(
    (one) => one.name.toLowerCase() === named.toLowerCase(),
  )
  const author = args.author ?? "alice"
  const number = args.number ?? 57
  if (repository === undefined || author === world.me || !isKnown(world, author)) return world
  const is = isAt(`${repository.name}#${number}`)
  if (world.pulls.some(is) || world.issues.some(is)) return world
  const pull = pullOf(
    {
      repository: repository.name,
      number,
      title: args.title ?? "Export the audit log",
      body: args.description ?? "Adds a CSV export of the audit log to the admin page.",
      branch: args.branch ?? (number === 57 ? BRANCHES[57] : `review-${number}`),
      base: repository.defaultBranch,
      author,
      requested: [world.me],
      labels: ["backend"],
      files: [
        { path: "src/audit.js", additions: 90, deletions: 0 },
        { path: "src/index.js", additions: 30, deletions: 8 },
      ],
    },
    at,
  )
  return {
    ...world,
    pulls: [...world.pulls, { ...pull, checks: rerun(pull, at, () => "success") }],
  }
}

/** A thread `threads-added` opens: on a line of a file. */
export interface NewThread {
  readonly path: string
  readonly line: number
  readonly body: string
}

const DEFAULT_THREADS: ReadonlyArray<NewThread> = [
  { path: "src/login.js", line: 24, body: "Should `next` be checked against our own origin?" },
  { path: "src/login.test.js", line: 8, body: "Could we test a `next` that points elsewhere?" },
]

/** A colleague (Bob unless said otherwise) opens threads, two by default. */
export const threadsAdded = (
  world: FakeWorld,
  now: number,
  args: On & {
    readonly author?: string | undefined
    readonly threads?: ReadonlyArray<NewThread> | undefined
  } = {},
): FakeWorld => {
  const author = args.author ?? "bob"
  if (!isKnown(world, author)) return world
  return touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at, first) => ({
    threads: [
      ...pull.threads,
      ...(args.threads ?? DEFAULT_THREADS).map(({ path, line, body }, index) => ({
        id: `PRRT_${first + index}`,
        path,
        line,
        resolvedBy: null,
        notes: [{ id: first + index, author, body, at }],
      })),
    ],
    reviews: [...pull.reviews, { id: first + 19, author, state: "COMMENTED", body: "", at }],
    requested: pull.requested.filter((one) => one !== author),
  }))
}

/** A colleague replies in the newest open thread of a pull request, else its newest. */
export const threadReplied = (
  world: FakeWorld,
  now: number,
  args: On & { readonly author?: string | undefined; readonly body?: string | undefined } = {},
): FakeWorld => {
  const author = args.author ?? "bob"
  if (!isKnown(world, author)) return world
  return touch(world, now, args.reference ?? REPLY_REFERENCE, (pull, at, id) => {
    const target = pull.threads.findLast((one) => one.resolvedBy === null) ?? pull.threads.at(-1)
    return {
      threads: pull.threads.map((one) =>
        one === target
          ? {
              ...one,
              notes: [...one.notes, { id, author, body: args.body ?? "Any news on this one?", at }],
            }
          : one,
      ),
    }
  })
}

/** Someone pushes commits (one of Bob's by default, 20 at most): their checks are not run. */
export const commitsPushed = (
  world: FakeWorld,
  now: number,
  args: On & { readonly author?: string | undefined; readonly count?: number | undefined } = {},
): FakeWorld => {
  const author = args.author ?? "bob"
  if (!isKnown(world, author)) return world
  const count = Math.min(20, Math.max(1, Math.trunc(args.count ?? 1)))
  return touch(world, now, args.reference ?? CUE_REFERENCE, (pull, at, id) => ({
    commits: [
      ...Array.from({ length: count }, (_, index) => ({
        sha: shaOf(`${id}:${index}`),
        title: `Follow-up ${index + 1}`,
        author,
        at,
      })).reverse(),
      ...pull.commits,
    ],
  }))
}

/** `acme/api#60`: a colleague opens an issue and assigns it to me. Once. */
export const issueAssigned = (world: FakeWorld, now: number): FakeWorld =>
  world.issues.some(isAt(ASSIGNED_REFERENCE))
    ? world
    : {
        ...world,
        issues: [
          ...world.issues,
          issueOf(
            {
              number: 60,
              title: "The audit log misses the exports",
              body: "Nothing says who exported the orders.",
              type: "Bug",
              author: "bob",
            },
            new Date(now).toISOString(),
          ),
        ],
      }

export const issueClosed = (world: FakeWorld, now: number, args: On = {}): FakeWorld => {
  const is = isAt(args.reference ?? CLOSED_REFERENCE)
  const at = new Date(now).toISOString()
  return {
    ...world,
    issues: world.issues.map((one) => (is(one) && one.state === "OPEN" ? closedOf(one, at) : one)),
  }
}

/** 15 % of the hour's points left: the copy waits, what I ask is still read. */
export const limitNear = (world: FakeWorld, now: number): FakeWorld => ({
  ...world,
  points: { left: POINTS_AN_HOUR * 0.15, resetAt: now + HOUR / 2 },
})

/** None left. */
export const limitHit = (world: FakeWorld, now: number): FakeWorld => ({
  ...world,
  points: { left: 0, resetAt: now + HOUR / 2 },
})

export const down = (world: FakeWorld): FakeWorld => ({ ...world, down: true })
export const up = (world: FakeWorld, now: number): FakeWorld => ({
  ...world,
  down: false,
  points: { left: POINTS_AN_HOUR, resetAt: now + HOUR },
})

/** The cues `remoteConformance` plays (`@daive/sandbox/testing`), by name. */
export const CONFORMANCE_CUES = {
  empty: { name: "empty" },
  many: { name: "many" },
  change: { name: "change" },
} as const

/** Whether the default searches bring `pull`: mine, assigned to me, to review or reviewed. */
const involvesMe = (world: FakeWorld, pull: FakePull) =>
  [pull.author, ...pull.assignees, ...pull.reviews.map((one) => one.author)].includes(world.me) ||
  pull.requested.some((one) => one === world.me || world.teams[one]?.includes(world.me) === true)

/** Nothing left to sync: what involves me is gone. */
export const emptied = (world: FakeWorld): FakeWorld => ({
  ...world,
  pulls: world.pulls.filter((pull) => !involvesMe(world, pull)),
  issues: world.issues.filter((issue) => !issue.assignees.includes(world.me)),
})

/** The most pull requests `many` makes: more than a search copies. */
export const MANY_AT_MOST = 600

/** Exactly `count` pull requests to sync: those that were go, and as many of mine take their place. */
export const many = (
  world: FakeWorld,
  now: number,
  args: { readonly count: number },
): FakeWorld => {
  const count = Math.min(MANY_AT_MOST, Math.max(0, Math.trunc(args.count)))
  const at = new Date(now).toISOString()
  return {
    ...world,
    pulls: [
      ...world.pulls.filter((pull) => !involvesMe(world, pull)),
      ...Array.from({ length: count }, (_, index) =>
        pullOf({ number: 1000 + index, title: `Made change ${index + 1}` }, at),
      ),
    ],
  }
}

/**
 * One pull request of mine changes so that one notice is told: Bob opens a thread on it whose body
 * is `text`, and its title becomes `text` too. Text a colleague wrote: what the plugin tells must
 * say none of it.
 */
export const changed = (
  world: FakeWorld,
  now: number,
  args: { readonly text: string },
): FakeWorld => {
  const mine = world.pulls.filter((one) => one.state === "OPEN" && one.author === world.me)
  const target = mine.find(isAt(CUE_REFERENCE)) ?? mine[0]
  if (target === undefined) return world
  const reference = referenceOf(target)
  return threadsAdded(
    touch(world, now, reference, () => ({ title: args.text })),
    now,
    {
      reference,
      threads: [{ path: target.files[0]?.path ?? "src/index.js", line: 1, body: args.text }],
    },
  )
}
