/**
 * Every write Daive may send to GitLab, as the closed list of its requests: the route of each
 * (method and path under its project) and the fields of its body, nothing else. Nothing that
 * merges, creates, closes or reopens: a body names only the fields of its own write, so no field
 * of the merge request a write does not own can ride along. Pure.
 */

/** The routes of the writes, under `/projects/:project`. The one list: a new write is added here. */
export const WRITE_ROUTES = {
  thread: { method: "POST", path: "/merge_requests/:iid/discussions" },
  note: { method: "POST", path: "/merge_requests/:iid/notes" },
  reply: { method: "POST", path: "/merge_requests/:iid/discussions/:discussion/notes" },
  draftNote: { method: "POST", path: "/merge_requests/:iid/draft_notes" },
  resolve: { method: "PUT", path: "/merge_requests/:iid/discussions/:discussion" },
  update: { method: "PUT", path: "/merge_requests/:iid" },
  approve: { method: "POST", path: "/merge_requests/:iid/approve" },
  playJob: { method: "POST", path: "/jobs/:job/play" },
  retryJob: { method: "POST", path: "/jobs/:job/retry" },
} as const

export type WriteRoute = keyof typeof WRITE_ROUTES

/** Where a comment goes on the diff, as GitLab takes it (`position`). */
export interface DiffPosition {
  readonly position_type: "text"
  readonly base_sha: string
  readonly start_sha: string
  readonly head_sha: string
  readonly old_path: string
  readonly new_path: string
  readonly new_line: number
}

/** A write on a merge request, by what it does. Its text is inert already (`inert.ts`). */
export type GitLabWrite =
  /** A thread, on the merge request or on a line of its diff. */
  | { readonly _tag: "Thread"; readonly body: string; readonly position: DiffPosition | null }
  /** A comment on the merge request, outside any thread. */
  | { readonly _tag: "Note"; readonly body: string }
  /** A reply in one of its threads. */
  | { readonly _tag: "Reply"; readonly discussion: string; readonly body: string }
  /** A draft note of my review, that I publish myself on GitLab. */
  | { readonly _tag: "DraftNote"; readonly body: string; readonly position: DiffPosition | null }
  | { readonly _tag: "Resolve"; readonly discussion: string; readonly resolved: boolean }
  | { readonly _tag: "AddLabels"; readonly labels: ReadonlyArray<string> }
  | { readonly _tag: "RemoveLabels"; readonly labels: ReadonlyArray<string> }
  /** Every reviewer it keeps, by id: those it has and those added. */
  | { readonly _tag: "SetReviewers"; readonly reviewerIds: ReadonlyArray<number> }
  | { readonly _tag: "SetDescription"; readonly description: string }
  /** Approves the commit `sha`: GitLab refuses once the branch moved past it. */
  | { readonly _tag: "Approve"; readonly sha: string }
  /** Starts the manual job `job` of its pipeline. */
  | { readonly _tag: "PlayJob"; readonly job: number }
  /** Runs the finished job `job` of its pipeline again, as a new job. */
  | { readonly _tag: "RetryJob"; readonly job: number }

/** A request of a write: its method, its path under the API root, its JSON body. */
export interface WriteRequest {
  readonly route: WriteRoute
  readonly method: "POST" | "PUT"
  readonly path: string
  readonly body: Readonly<Record<string, unknown>>
}

/** The path of `route` under the project `projectId`, its `:names` filled (each one segment). */
const pathOf = (
  route: WriteRoute,
  projectId: number,
  values: Readonly<Record<string, string | number>>,
): string =>
  `/projects/${projectId}${WRITE_ROUTES[route].path.replace(/:([a-z]+)/g, (_, name: string) =>
    encodeURIComponent(String(values[name] ?? "")),
  )}`

const request = (
  route: WriteRoute,
  projectId: number,
  values: Readonly<Record<string, string | number>>,
  body: Readonly<Record<string, unknown>>,
): WriteRequest => ({
  route,
  method: WRITE_ROUTES[route].method,
  path: pathOf(route, projectId, values),
  body,
})

/**
 * The request of `what` on the merge request `iid` of the project `projectId`. A label holds no
 * comma (`labelProblem`): the comma-separated list GitLab reads gives back the same labels.
 */
export const requestOf = (projectId: number, iid: number, what: GitLabWrite): WriteRequest => {
  const on = { iid }
  switch (what._tag) {
    case "Thread":
      return request("thread", projectId, on, {
        body: what.body,
        ...(what.position === null ? {} : { position: what.position }),
      })
    case "Note":
      return request("note", projectId, on, { body: what.body })
    case "Reply":
      return request(
        "reply",
        projectId,
        { ...on, discussion: what.discussion },
        {
          body: what.body,
        },
      )
    case "DraftNote":
      return request("draftNote", projectId, on, {
        note: what.body,
        ...(what.position === null ? {} : { position: what.position }),
      })
    case "Resolve":
      return request(
        "resolve",
        projectId,
        { ...on, discussion: what.discussion },
        {
          resolved: what.resolved,
        },
      )
    case "AddLabels":
      return request("update", projectId, on, { add_labels: what.labels.join(",") })
    case "RemoveLabels":
      return request("update", projectId, on, { remove_labels: what.labels.join(",") })
    case "SetReviewers":
      return request("update", projectId, on, { reviewer_ids: [...what.reviewerIds] })
    case "SetDescription":
      return request("update", projectId, on, { description: what.description })
    case "Approve":
      return request("approve", projectId, on, { sha: what.sha })
    case "PlayJob":
      return request("playJob", projectId, { job: what.job }, {})
    case "RetryJob":
      return request("retryJob", projectId, { job: what.job }, {})
  }
}
