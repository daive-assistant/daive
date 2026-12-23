import { parseReference } from "../shared/reference.ts"
import {
  type FakeDiscussion,
  type FakeJob,
  type FakeJobSpec,
  type FakeMergeRequest,
  type FakeWorld,
  headShaOf,
} from "./state.ts"
import { MR_57_BRANCH, madeMergeRequest } from "./world.ts"

/**
 * What the cues do to the fake GitLab's world (pure): they move a merge request, `team/api!42`
 * unless they name another by its reference (`team/web!12`), or take the whole instance down and
 * up. Without arguments, each does what it always does.
 */

/** The merge request the cues move when they name none. */
export const CUE_REFERENCE = "team/api!42"

/** The project of `world` at `path`, as GitLab matches it (case aside). */
const projectAt = (world: FakeWorld, path: string) =>
  world.projects.find((one) => one.path.toLowerCase() === path.toLowerCase())

/** The merge request `reference` names in `world`. */
const mergeRequestOf = (world: FakeWorld, reference: string) => {
  const target = parseReference(reference)
  if (target === null) return undefined
  const project = projectAt(world, target.project)
  if (project === undefined) return undefined
  return world.mergeRequests.find((mr) => mr.projectId === project.id && mr.iid === target.iid)
}

/** `mr` changed by `change` (given the world's next id), stamped `now`; the world as is without it. */
const touch = (
  world: FakeWorld,
  now: number,
  reference: string,
  change: (mr: FakeMergeRequest, id: number) => FakeMergeRequest,
): FakeWorld => {
  const target = mergeRequestOf(world, reference)
  if (target === undefined) return world
  return {
    ...world,
    nextId: world.nextId + 10,
    mergeRequests: world.mergeRequests.map((mr) =>
      mr === target ? { ...change(mr, world.nextId), updatedAt: new Date(now).toISOString() } : mr,
    ),
  }
}

/** The jobs of a pipeline when nothing says others. */
const DEFAULT_JOBS: ReadonlyArray<FakeJobSpec> = [
  { name: "lint", stage: "test" },
  { name: "unit", stage: "test" },
]

/** The jobs a new pipeline of `mr` runs: its own, else its project's, else `lint` and `unit`. */
const jobsOf = (world: FakeWorld, mr: FakeMergeRequest): ReadonlyArray<FakeJobSpec> =>
  mr.jobs.length > 0
    ? mr.jobs.map(({ name, stage }) => ({ name, stage }))
    : (world.projects.find((one) => one.id === mr.projectId)?.jobs ?? DEFAULT_JOBS)

/** The stages of `jobs`, in the order they first come. */
const stagesOf = (jobs: ReadonlyArray<FakeJobSpec>) => [...new Set(jobs.map((one) => one.stage))]

/** A new job of a pipeline, numbered after the pipeline's own id. */
const jobAt = (id: number, index: number, spec: FakeJobSpec, status: string): FakeJob => ({
  id: id + 1 + index,
  name: spec.name,
  stage: spec.stage,
  status,
  allowFailure: false,
})

/** What `pipeline-fails` may say. */
export interface PipelineFailure {
  /** `team/api!42` by default. */
  readonly reference?: string | undefined
  /** The job that fails: `unit` by default. */
  readonly job?: string | undefined
}

/**
 * A new head pipeline that fails on one job (`unit` by default): its stages before that job's pass,
 * the other jobs of its stage pass, the later stages are skipped. A job the merge request does not
 * run is added to the stage `test`.
 */
export const pipelineFails = (
  world: FakeWorld,
  now: number,
  args: PipelineFailure = {},
): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr, id) => {
    const failing = args.job ?? "unit"
    const own = jobsOf(world, mr)
    const jobs = own.some((one) => one.name === failing)
      ? own
      : [...own, { name: failing, stage: "test" }]
    const stages = stagesOf(jobs)
    const failingStage = stages.indexOf(jobs.find((one) => one.name === failing)?.stage ?? "test")
    return {
      ...mr,
      pipeline: { id, status: "failed", sha: headShaOf(mr) },
      jobs: jobs.map((spec, index) => {
        if (spec.name === failing) {
          return { ...jobAt(id, index, spec, "failed"), failureReason: "script_failure" }
        }
        const stage = stages.indexOf(spec.stage)
        return jobAt(id, index, spec, stage <= failingStage ? "success" : "skipped")
      }),
    }
  })

/** A new head pipeline that passes: every job of the merge request succeeds. */
export const pipelinePasses = (
  world: FakeWorld,
  now: number,
  args: { readonly reference?: string | undefined } = {},
): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr, id) => ({
    ...mr,
    pipeline: { id, status: "success", sha: headShaOf(mr) },
    jobs: jobsOf(world, mr).map((spec, index) => jobAt(id, index, spec, "success")),
  }))

/**
 * Every child pipeline a trigger job of the merge request started ends, `success` unless said
 * otherwise, its jobs and the trigger job with it.
 */
export const childPipelineEnds = (
  world: FakeWorld,
  now: number,
  args: { readonly reference: string; readonly status?: "success" | "failed" | undefined },
): FakeWorld =>
  touch(world, now, args.reference, (mr) => {
    const status = args.status ?? "success"
    return {
      ...mr,
      jobs: mr.jobs.map((one) =>
        one.child == null || one.child.status !== "running"
          ? one
          : {
              ...one,
              status,
              child: {
                ...one.child,
                status,
                jobs: one.child.jobs.map((inner) => ({ ...inner, status })),
              },
            },
      ),
    }
  })

/**
 * A new head pipeline that runs: its first stage passed, the first job of the next one runs, the
 * others wait (one stage alone: its first job runs). No event: a running pipeline is not news.
 */
export const pipelineRuns = (
  world: FakeWorld,
  now: number,
  args: { readonly reference?: string | undefined } = {},
): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr, id) => {
    const jobs = jobsOf(world, mr)
    const stages = stagesOf(jobs)
    const running = stages.length > 1 ? stages[1] : stages[0]
    const first = jobs.findIndex((one) => one.stage === running)
    return {
      ...mr,
      pipeline: { id, status: "running", sha: headShaOf(mr) },
      jobs: jobs.map((spec, index) =>
        jobAt(
          id,
          index,
          spec,
          index === first
            ? "running"
            : stages.length > 1 && spec.stage === stages[0]
              ? "success"
              : "created",
        ),
      ),
    }
  })

/**
 * `by` approves the merge request: their approval, and their review state `approved`. Someone the
 * world does not know changes nothing.
 */
export const approved = (
  world: FakeWorld,
  now: number,
  args: { readonly reference: string; readonly by: string },
): FakeWorld => {
  if (args.by !== world.me && world.users[args.by] === undefined) return world
  return touch(world, now, args.reference, (mr) => ({
    ...mr,
    approvedBy: mr.approvedBy.includes(args.by) ? mr.approvedBy : [...mr.approvedBy, args.by],
    reviewStates: { ...mr.reviewStates, [args.by]: "approved" },
  }))
}

/** The merge request now conflicts with its target branch. */
export const conflicts = (
  world: FakeWorld,
  now: number,
  args: { readonly reference?: string | undefined } = {},
): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr) => ({ ...mr, hasConflicts: true }))

/** The merge request merged. */
export const merged = (
  world: FakeWorld,
  now: number,
  args: { readonly reference?: string | undefined } = {},
): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr) => ({ ...mr, state: "merged" }))

/** The merge request `review-requested` opens without arguments: someone else's, in `team/api`. */
export const REVIEW_REFERENCE = "team/api!57"

/**
 * `team/api!57` opened by a colleague, me as its reviewer: it is to review. Once: again, it
 * changes nothing.
 */
export const reviewRequested = (world: FakeWorld, now: number): FakeWorld => {
  const projectId = 1
  const iid = 57
  if (world.mergeRequests.some((mr) => mr.projectId === projectId && mr.iid === iid)) return world
  const at = new Date(now).toISOString()
  const id = world.nextId
  const mr: FakeMergeRequest = {
    id: 1000 + iid,
    iid,
    projectId,
    title: "Export the audit log",
    description: "Adds a CSV export of the audit log to the admin page.",
    state: "opened",
    sourceBranch: MR_57_BRANCH,
    targetBranch: "main",
    author: "alice",
    assignees: [],
    reviewers: [world.me],
    labels: ["RFR", "backend"],
    draft: false,
    hasConflicts: false,
    pipeline: null,
    jobs: [],
    approvalsRequired: 1,
    approvedBy: [],
    discussions: [],
    changes: 5,
    lines: { additions: 120, deletions: 8 },
    createdAt: at,
    updatedAt: at,
  }
  return {
    ...world,
    nextId: id + 10,
    mergeRequests: [
      ...world.mergeRequests,
      { ...mr, pipeline: { id, status: "success", sha: headShaOf(mr) } },
    ],
  }
}

/** What `review-requested` and `opened` may say of the merge request they open; the rest is made up. */
export interface ReviewRequest {
  readonly title?: string | undefined
  /** The world's first project by default (`team/api`); an unknown path changes nothing. */
  readonly project?: string | undefined
  /** One of the world's people, not me; `alice` by default. */
  readonly author?: string | undefined
  /** Its number: the project's highest plus one by default; one that exists changes nothing. */
  readonly iid?: number | undefined
  /** Its source branch: `review-<iid>` by default. */
  readonly branch?: string | undefined
  readonly description?: string | undefined
}

/**
 * Someone opens a merge request and asks me to review it: a new one, its pipeline green with its
 * project's jobs, in the world's first project unless said otherwise. An unknown project, an
 * author who is me or nobody, or a number already taken changes nothing.
 */
export const reviewRequestedWith = (
  world: FakeWorld,
  now: number,
  args: ReviewRequest = {},
  reviewers: ReadonlyArray<string> = [world.me],
): FakeWorld => {
  const path = args.project ?? world.projects[0]?.path
  const project = path === undefined ? undefined : projectAt(world, path)
  const author = args.author ?? "alice"
  if (project === undefined || author === world.me || world.users[author] === undefined) {
    return world
  }
  const own = world.mergeRequests.filter((mr) => mr.projectId === project.id)
  const iid = args.iid ?? 1 + Math.max(0, ...own.map((mr) => mr.iid))
  if (own.some((mr) => mr.iid === iid)) return world
  const at = new Date(now).toISOString()
  const id = world.nextId
  const mr: FakeMergeRequest = {
    id: 1 + Math.max(0, ...world.mergeRequests.map((one) => one.id)),
    iid,
    projectId: project.id,
    title: args.title ?? `Review request ${iid}`,
    description: args.description ?? "",
    state: "opened",
    sourceBranch: args.branch ?? `review-${iid}`,
    targetBranch: project.defaultBranch ?? "main",
    author,
    assignees: [],
    reviewers,
    labels: ["RFR"],
    draft: false,
    hasConflicts: false,
    pipeline: null,
    jobs: (project.jobs ?? DEFAULT_JOBS).map((spec, index) => jobAt(id, index, spec, "success")),
    approvalsRequired: 1,
    approvedBy: [],
    discussions: [],
    changes: 2,
    lines: { additions: 24, deletions: 3 },
    createdAt: at,
    updatedAt: at,
  }
  const green = { ...mr, pipeline: { id, status: "success", sha: headShaOf(mr) } }
  return { ...world, nextId: id + 10, mergeRequests: [...world.mergeRequests, green] }
}

/**
 * A colleague opens a merge request that is none of my business yet: nobody is asked to review it,
 * so no view of mine lists it. What shows it is what it is about: the issue its branch names.
 */
export const opened = (world: FakeWorld, now: number, args: ReviewRequest): FakeWorld =>
  reviewRequestedWith(world, now, args, [])

/** A thread `threads-added` opens: on a line of a file. */
export interface NewThread {
  readonly path: string
  readonly line: number
  readonly body: string
}

/** The threads `threads-added` opens when it is told none. */
const DEFAULT_THREADS: ReadonlyArray<NewThread> = [
  { path: "src/auth/login.ts", line: 24, body: "Should `next` be checked against our own origin?" },
  {
    path: "src/auth/login.test.ts",
    line: 8,
    body: "Could we test a `next` that points elsewhere?",
  },
]

/** What `threads-added` may say. */
export interface ThreadsAdded {
  /** `team/api!42` by default. */
  readonly reference?: string | undefined
  /** Who opens them: `bob` by default. */
  readonly author?: string | undefined
  /** Two on `src/auth/login.ts` by default. */
  readonly threads?: ReadonlyArray<NewThread> | undefined
}

/** A colleague opens threads on a merge request: two of Bob's on `team/api!42` by default. */
export const threadsAdded = (world: FakeWorld, now: number, args: ThreadsAdded = {}): FakeWorld =>
  touch(world, now, args.reference ?? CUE_REFERENCE, (mr, id) => {
    const at = new Date(now).toISOString()
    const author = args.author ?? "bob"
    return {
      ...mr,
      discussions: [
        ...mr.discussions,
        ...(args.threads ?? DEFAULT_THREADS).map((thread, index) => ({
          id: `d${id + index + 1}`,
          notes: [
            {
              id: id + index + 1,
              author,
              body: thread.body,
              resolvable: true,
              resolved: false,
              createdAt: at,
              path: thread.path,
              line: thread.line,
            },
          ],
        })),
      ],
    }
  })

/** The merge request `thread-replied` moves when it names none: mine, Bob's threads open on it. */
export const REPLY_REFERENCE = "team/api!41"

/** What `thread-replied` may say. */
export interface ThreadReply {
  /** `team/api!41` by default. */
  readonly reference?: string | undefined
  /** The discussion replied to (`d7004`): the newest unresolved one by default, else the newest. */
  readonly discussion?: string | undefined
  /** Who replies: `bob` by default. */
  readonly author?: string | undefined
  readonly body?: string | undefined
}

/** A discussion someone wrote in, not one GitLab wrote itself. */
const isWritten = (discussion: FakeDiscussion) =>
  discussion.notes.some((note) => note.system !== true)

const isOpen = (discussion: FakeDiscussion) =>
  discussion.notes.some((note) => note.resolvable && !note.resolved)

/**
 * Someone replies in a discussion that is already there (Bob in the newest open thread of
 * `team/api!41` by default). A merge request without one, a discussion it does not have, or an
 * author the world does not know changes nothing.
 */
export const threadReplied = (world: FakeWorld, now: number, args: ThreadReply = {}): FakeWorld => {
  const reference = args.reference ?? REPLY_REFERENCE
  const author = args.author ?? "bob"
  const mr = mergeRequestOf(world, reference)
  if (mr === undefined || (author !== world.me && world.users[author] === undefined)) return world
  const written = mr.discussions.filter(isWritten)
  const target =
    args.discussion === undefined
      ? (written.findLast(isOpen) ?? written.at(-1))
      : written.find((discussion) => discussion.id === args.discussion)
  const [first] = target?.notes ?? []
  if (target === undefined || first === undefined) return world
  return touch(world, now, reference, (held, id) => ({
    ...held,
    discussions: held.discussions.map((discussion) =>
      discussion.id === target.id
        ? {
            ...discussion,
            notes: [
              ...discussion.notes,
              {
                id,
                author,
                body: args.body ?? "Any news on this one?",
                resolvable: first.resolvable,
                resolved: first.resolved,
                createdAt: new Date(now).toISOString(),
                path: null,
                line: null,
              },
            ],
          }
        : discussion,
    ),
  }))
}

/** What `commits-pushed` may say. */
export interface CommitsPush {
  /** `team/api!42` by default. */
  readonly reference?: string | undefined
  /** Who pushes: `bob` by default. */
  readonly author?: string | undefined
  /** How many commits: 1 by default, 20 at most. */
  readonly count?: number | undefined
}

/**
 * Someone pushes commits to a merge request's branch (one of Bob's to `team/api!42` by default):
 * its head moves to the newest, and GitLab writes down who pushed ("added 1 commit"), as it does.
 * Its pipeline stays as it was. An author the world does not know changes nothing.
 */
export const commitsPushed = (world: FakeWorld, now: number, args: CommitsPush = {}): FakeWorld => {
  const author = args.author ?? "bob"
  if (author !== world.me && world.users[author] === undefined) return world
  const count = Math.min(20, Math.max(1, Math.trunc(args.count ?? 1)))
  return touch(world, now, args.reference ?? CUE_REFERENCE, (mr, id) => {
    const at = new Date(now).toISOString()
    const pushed = Array.from({ length: count }, (_, index) => ({
      sha: `${id.toString(16).padStart(6, "0")}${index.toString(16).padStart(2, "0")}${"b0a7c0de".repeat(4)}`,
      title: `Follow-up ${index + 1}`,
      author,
      at,
    })).reverse()
    return {
      ...mr,
      commits: [...pushed, ...(mr.commits ?? [])],
      discussions: [
        ...mr.discussions,
        {
          id: `s${id}`,
          notes: [
            {
              id,
              author,
              body: `added ${count} ${count === 1 ? "commit" : "commits"}`,
              resolvable: false,
              resolved: false,
              createdAt: at,
              path: null,
              line: null,
              system: true,
            },
          ],
        },
      ],
    }
  })
}

export const down = (world: FakeWorld): FakeWorld => ({ ...world, down: true })
export const up = (world: FakeWorld): FakeWorld => ({ ...world, down: false })

/**
 * The cues `remoteConformance` plays (`@daive/sandbox/testing`), by name: `empty` leaves nothing
 * to sync, `many` leaves `count` merge requests to sync, `change` has a colleague open a thread.
 */
export const CONFORMANCE_CUES = {
  empty: { name: "empty" },
  many: { name: "many" },
  change: { name: "change" },
} as const

/** Whether the default sync queries bring `mr`: mine, assigned to me, or to review. */
const involvesMe = (world: FakeWorld, mr: FakeMergeRequest) =>
  mr.author === world.me || mr.assignees.includes(world.me) || mr.reviewers.includes(world.me)

/** Nothing left to sync: every merge request I wrote, am assigned or review is gone. */
export const emptied = (world: FakeWorld): FakeWorld => ({
  ...world,
  mergeRequests: world.mergeRequests.filter((mr) => !involvesMe(world, mr)),
})

/** The most merge requests `many` makes. */
export const MANY_AT_MOST = 500

/**
 * Exactly `count` merge requests to sync (500 at most): those that were go, and `count` of mine
 * take their place in `team/api`, each opened now.
 */
export const many = (
  world: FakeWorld,
  now: number,
  args: { readonly count: number },
): FakeWorld => {
  const count = Math.min(MANY_AT_MOST, Math.max(0, Math.trunc(args.count)))
  const at = new Date(now).toISOString()
  return {
    ...world,
    mergeRequests: [
      ...emptied(world).mergeRequests,
      ...Array.from({ length: count }, (_, index) => madeMergeRequest(index, at)),
    ],
  }
}

/**
 * One merge request of mine changes so that one notice is told: Bob opens a thread on it whose
 * body is `text`, and its title becomes `text` too (`team/api!42`, else my first opened one). Text
 * a colleague wrote: what the plugin tells must say none of it.
 */
export const changed = (
  world: FakeWorld,
  now: number,
  args: { readonly text: string },
): FakeWorld => {
  const mine = (mr: FakeMergeRequest | undefined) =>
    mr !== undefined && mr.state === "opened" && mr.author === world.me
  const target = mine(mergeRequestOf(world, CUE_REFERENCE))
    ? mergeRequestOf(world, CUE_REFERENCE)
    : world.mergeRequests.find(mine)
  const path = world.projects.find((one) => one.id === target?.projectId)?.path
  if (target === undefined || path === undefined) return world
  const reference = `${path}!${target.iid}`
  const titled = touch(world, now, reference, (mr) => ({ ...mr, title: args.text }))
  return threadsAdded(titled, now, {
    reference,
    author: "bob",
    threads: [{ path: target.paths?.[0] ?? "src/file-1.js", line: 1, body: args.text }],
  })
}
