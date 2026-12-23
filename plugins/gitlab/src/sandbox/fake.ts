import type {
  FakeDiscussion,
  FakeDraftNote,
  FakeJob,
  FakeMergeRequest,
  FakeNote,
  FakeWorld,
} from "./state.ts"
import { headShaOf, shaOf } from "./state.ts"

/**
 * The fake GitLab's answers (API v4), as pure functions of its world and a request: the routes the
 * plugin reads, with GitLab's shapes, statuses and paging headers (`answer`), and the writes it
 * sends (`write`), each changing the world as GitLab would, or refused as GitLab refuses it. Any
 * other path is a 404, any other write a 405.
 */

export interface FakeRequest {
  readonly method: string
  /** Path and query, as the server received them (`/api/v4/merge_requests?state=opened`). */
  readonly url: string
  /** `Authorization: Bearer …` or `PRIVATE-TOKEN`. */
  readonly token: string | null
  /** The `Host` header: the links it gives point back at it. */
  readonly host: string
}

export interface FakeAnswer {
  readonly status: number
  readonly body: unknown
  readonly headers?: Readonly<Record<string, string>>
}

const json = (body: unknown, headers?: Readonly<Record<string, string>>): FakeAnswer =>
  headers === undefined ? { status: 200, body } : { status: 200, body, headers }

const notFound: FakeAnswer = { status: 404, body: { message: "404 Not found" } }

const userIdOf = (username: string) =>
  Math.abs([...username].reduce((hash, char) => hash * 31 + char.charCodeAt(0), 7)) % 100_000

const user = (world: FakeWorld, username: string) => ({
  id: userIdOf(username),
  username,
  name: world.users[username] ?? username,
  state: "active",
  // No picture: the browser would fetch it from elsewhere. The initials show.
  avatar_url: null,
})

/** GitLab's default label color, and the text color it picks for it. */
const LABEL_DEFAULT = "#6699cc"

/** The text color GitLab picks for a label color: dark on a light one, light on a dark one. */
const textColorOf = (color: string): string => {
  const hex = color.replace("#", "")
  const [r, g, b] = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) || 0)
  return (r ?? 0) * 0.299 + (g ?? 0) * 0.587 + (b ?? 0) * 0.114 > 150 ? "#1F1E24" : "#FFFFFF"
}

/** The labels every project of the world has. */
const labelNames = (world: FakeWorld): ReadonlyArray<string> => Object.keys(world.labelColors ?? {})

const labelsOf = (world: FakeWorld, mr: FakeMergeRequest, details: boolean) =>
  details
    ? mr.labels.map((name) => {
        const color = world.labelColors?.[name] ?? LABEL_DEFAULT
        return { name, color, text_color: textColorOf(color) }
      })
    : mr.labels

/** The checkboxes of a description, as GitLab counts them. */
const tasksOf = (description: string) => {
  const boxes = description.match(/^\s*[-*] \[[ xX]\]/gm) ?? []
  return {
    count: boxes.length,
    completed_count: boxes.filter((box) => /\[[xX]\]/.test(box)).length,
  }
}

const projectPath = (world: FakeWorld, id: number) =>
  world.projects.find((project) => project.id === id)?.path ?? "unknown/unknown"

const isResolved = (discussion: FakeDiscussion) =>
  discussion.notes.every((note) => !note.resolvable || note.resolved)

/** The SHAs of a merge request's diff (`diff_refs`): its head is its newest commit. */
const diffRefsOf = (mr: FakeMergeRequest) => {
  const base = shaOf(`${mr.id}:base`)
  return {
    base_sha: base,
    start_sha: base,
    head_sha: headShaOf(mr),
  }
}

/** A merge request as GitLab's REST API gives it. */
const restOf = (world: FakeWorld, origin: string, mr: FakeMergeRequest, details = false) => {
  const path = projectPath(world, mr.projectId)
  const web = `${origin}/${path}/-/merge_requests/${mr.iid}`
  const unresolved = mr.discussions.some((discussion) => !isResolved(discussion))
  const approved = mr.approvedBy.length >= mr.approvalsRequired
  return {
    id: mr.id,
    iid: mr.iid,
    project_id: mr.projectId,
    title: mr.title,
    description: mr.description,
    state: mr.state,
    web_url: web,
    source_branch: mr.sourceBranch,
    target_branch: mr.targetBranch,
    author: user(world, mr.author),
    assignees: mr.assignees.map((name) => user(world, name)),
    reviewers: mr.reviewers.map((name) => user(world, name)),
    labels: labelsOf(world, mr, details),
    draft: mr.draft,
    work_in_progress: mr.draft,
    has_conflicts: mr.hasConflicts,
    detailed_merge_status: mr.draft
      ? "draft_status"
      : mr.hasConflicts
        ? "conflict"
        : mr.pipeline !== null && mr.pipeline.status !== "success"
          ? "ci_still_running"
          : unresolved
            ? "discussions_not_resolved"
            : approved
              ? "mergeable"
              : "not_approved",
    head_pipeline:
      mr.pipeline === null
        ? null
        : {
            id: mr.pipeline.id,
            status: mr.pipeline.status,
            sha: mr.pipeline.sha,
            web_url: `${origin}/${path}/-/pipelines/${mr.pipeline.id}`,
          },
    references: { full: `${path}!${mr.iid}` },
    created_at: mr.createdAt,
    updated_at: mr.updatedAt,
    changes_count: mr.changes === undefined ? null : String(mr.changes),
    user_notes_count: mr.discussions
      .flatMap((discussion) => discussion.notes)
      .filter((note) => note.system !== true).length,
    milestone:
      mr.milestone === undefined
        ? null
        : {
            title: mr.milestone.title,
            due_date: mr.milestone.dueDate,
            web_url: `${origin}/${path}/-/milestones/1`,
          },
    task_completion_status: tasksOf(mr.description),
    squash: mr.squash ?? false,
    force_remove_source_branch: mr.removeSourceBranch ?? false,
    merge_when_pipeline_succeeds: false,
    merge_error: null,
    diverged_commits_count: mr.divergedCommits ?? 0,
    source_project_id: mr.projectId,
    // Its head commit, as its diff says: a new pipeline on the same commit does not move it.
    sha: diffRefsOf(mr).head_sha,
    upvotes: mr.approvedBy.length,
    downvotes: 0,
    merged_by: mr.state === "merged" ? user(world, mr.reviewers[0] ?? world.me) : null,
    merged_at: mr.state === "merged" ? mr.updatedAt : null,
    closed_at: mr.state === "closed" ? mr.updatedAt : null,
    diff_refs: diffRefsOf(mr),
  }
}

const approvalsOf = (world: FakeWorld, mr: FakeMergeRequest) => ({
  approved: mr.approvedBy.length >= mr.approvalsRequired,
  approvals_required: mr.approvalsRequired,
  approvals_left: Math.max(0, mr.approvalsRequired - mr.approvedBy.length),
  approved_by: mr.approvedBy.map((name) => ({ user: user(world, name) })),
})

/** Its approval rules as `/approval_state` gives them. */
const approvalStateOf = (world: FakeWorld, mr: FakeMergeRequest) => {
  const own =
    mr.approvalRules ?? world.projects.find((one) => one.id === mr.projectId)?.approvalRules
  const rules = own ?? [
    { name: "All Members", required: mr.approvalsRequired, eligible: mr.reviewers },
  ]
  return {
    approval_rules_overwritten: false,
    rules: rules.map((rule, index) => {
      const approvedBy = mr.approvedBy.filter((name) => rule.eligible.includes(name))
      return {
        id: index + 1,
        name: rule.name,
        rule_type: own === undefined ? "any_approver" : "regular",
        approvals_required: rule.required,
        approved: approvedBy.length >= rule.required,
        approved_by: approvedBy.map((name) => user(world, name)),
        eligible_approvers: rule.eligible.map((name) => user(world, name)),
      }
    }),
  }
}

/**
 * Its diff as `/diffs` gives it: one entry per changed file, its added and deleted lines spread
 * over them, so that what the plugin counts is what the world says.
 */
const diffsOf = (mr: FakeMergeRequest) => {
  const paths = mr.paths ?? []
  const files = paths.length > 0 ? paths.length : Math.max(1, mr.changes ?? 1)
  const { additions, deletions } = mr.lines ?? { additions: files * 6, deletions: files * 2 }
  const share = (total: number, index: number) =>
    Math.floor(total / files) + (index < total % files ? 1 : 0)
  return Array.from({ length: files }, (_, index) => {
    const added = share(additions, index)
    const deleted = share(deletions, index)
    const path = paths[index] ?? `src/file-${index + 1}.js`
    return {
      old_path: path,
      new_path: path,
      new_file: false,
      renamed_file: false,
      deleted_file: false,
      diff: [
        `@@ -1,${deleted + 1} +1,${added + 1} @@`,
        " // unchanged",
        ...Array.from({ length: deleted }, (_, line) => `-old line ${line + 1}`),
        ...Array.from({ length: added }, (_, line) => `+new line ${line + 1}`),
      ].join("\n"),
    }
  })
}

/** A note as GitLab's REST API gives it. */
const noteJson = (world: FakeWorld, note: FakeNote) => ({
  id: note.id,
  type: note.path === null ? "DiscussionNote" : "DiffNote",
  author: user(world, note.author),
  body: note.body,
  created_at: note.createdAt,
  updated_at: note.updatedAt ?? note.createdAt,
  system: note.system ?? false,
  internal: note.internal ?? false,
  resolvable: note.resolvable,
  resolved: note.resolved,
  resolved_by: note.resolved && note.resolvedBy !== undefined ? user(world, note.resolvedBy) : null,
  resolved_at: note.resolved && note.resolvedBy !== undefined ? note.createdAt : null,
  position:
    note.path === null
      ? null
      : {
          new_path: note.path,
          new_line: note.line,
          old_path: note.path,
          old_line: note.oldLine ?? null,
        },
})

/** A discussion as GitLab's REST API gives it. */
const discussionOf = (world: FakeWorld, discussion: FakeDiscussion) => ({
  id: discussion.id,
  individual_note: discussion.notes.length === 1 && discussion.notes[0]?.resolvable !== true,
  notes: discussion.notes.map((note) => noteJson(world, note)),
})

/** A draft note as GitLab's REST API gives it. */
const draftJson = (draft: FakeDraftNote) => ({
  id: draft.id,
  author_id: userIdOf(draft.author),
  note: draft.note,
  position:
    draft.path === null
      ? null
      : { new_path: draft.path, old_path: draft.path, new_line: draft.line },
})

/** A pipeline as GitLab's REST API gives it. */
const pipelineJson = (world: FakeWorld, origin: string, mr: FakeMergeRequest) => {
  const pipeline = mr.pipeline
  if (pipeline === null) return null
  const path = projectPath(world, mr.projectId)
  const durations = mr.jobs.map((one) => one.duration ?? 0)
  const total = durations.reduce((sum, one) => sum + one, 0)
  const finished = pipeline.status !== "running" && pipeline.status !== "pending"
  return {
    id: pipeline.id,
    iid: pipeline.id - 4000,
    project_id: mr.projectId,
    status: pipeline.status,
    ref: `refs/merge-requests/${mr.iid}/head`,
    sha: pipeline.sha,
    source: "merge_request_event",
    created_at: mr.updatedAt,
    updated_at: mr.updatedAt,
    started_at: mr.updatedAt,
    finished_at: finished ? mr.updatedAt : null,
    duration: finished ? total : null,
    queued_duration: 4,
    coverage: null,
    web_url: `${origin}/${path}/-/pipelines/${pipeline.id}`,
  }
}

/** A job as GitLab's REST API gives it. */
const jobJson = (world: FakeWorld, origin: string, mr: FakeMergeRequest, one: FakeJob) => ({
  id: one.id,
  name: one.name,
  stage: one.stage,
  status: one.status,
  allow_failure: one.allowFailure,
  duration: one.duration ?? null,
  queued_duration: 2,
  failure_reason: one.failureReason ?? null,
  web_url: `${origin}/${projectPath(world, mr.projectId)}/-/jobs/${one.id}`,
  pipeline: mr.pipeline === null ? null : { id: mr.pipeline.id, status: mr.pipeline.status },
  // A trigger job says the pipeline it started, `null` until it did; no other job names one.
  ...(one.child === undefined
    ? {}
    : {
        downstream_pipeline:
          one.child === null
            ? null
            : { id: one.child.id, project_id: mr.projectId, status: one.child.status },
      }),
})

/** The child pipeline `id` of a project, or its jobs. */
const childAnswer = (
  world: FakeWorld,
  origin: string,
  projectId: number,
  route: ReadonlyArray<string>,
  params: URLSearchParams,
): FakeAnswer => {
  for (const mr of world.mergeRequests.filter((one) => one.projectId === projectId)) {
    const child = mr.jobs.find((one) => String(one.child?.id) === route[3])?.child
    if (child == null) continue
    const path = projectPath(world, projectId)
    if (route.length === 4) {
      return json({
        id: child.id,
        status: child.status,
        ref: mr.sourceBranch,
        source: "parent_pipeline",
        web_url: `${origin}/${path}/-/pipelines/${child.id}`,
      })
    }
    const jobs = child.jobs.map((one) =>
      jobJson(world, origin, mr, { ...one, allowFailure: false }),
    )
    return page(route[4] === "jobs" ? jobs : [], params)
  }
  return notFound
}

/** The merge request a pipeline belongs to. */
const ownerOfPipeline = (world: FakeWorld, projectId: number, pipelineId: string) =>
  world.mergeRequests.find(
    (one) => one.projectId === projectId && String(one.pipeline?.id) === pipelineId,
  )

/** Splits `/a/b%2Fc?x=1&y[]=2` into decoded segments and the query. */
const parse = (url: string) => {
  const [path = "", query = ""] = url.split("?", 2)
  const segments = path
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
  return { segments, params: new URLSearchParams(query) }
}

const findProject = (world: FakeWorld, idOrPath: string) =>
  /^[0-9]+$/.test(idOrPath)
    ? world.projects.find((project) => project.id === Number(idOrPath))
    : world.projects.find((project) => project.path.toLowerCase() === idOrPath.toLowerCase())

/** GitLab's list of merge requests, narrowed as its query says (the parameters Daive sends). */
const listOf = (
  world: FakeWorld,
  origin: string,
  params: URLSearchParams,
  within: (mr: FakeMergeRequest) => boolean,
): FakeAnswer => {
  const state = params.get("state")
  const author = params.get("author_username")
  const notAuthor = params.get("not[author_username]")
  const assignee = params.get("assignee_username")
  const reviewer = params.get("reviewer_username")
  const listed = (name: string) => (params.get(name) ?? "").split(",").filter((one) => one !== "")
  const labels = listed("labels")
  const notLabels = listed("not[labels]")
  const wip = params.get("wip")
  const source = params.get("source_branch")
  const target = params.get("target_branch")
  const iids = params.getAll("iids[]")
  const has = (mr: { readonly labels: ReadonlyArray<string> }, label: string) =>
    mr.labels.some((one) => one.toLowerCase() === label.toLowerCase())
  const found = world.mergeRequests
    .filter(within)
    .filter((mr) => iids.length === 0 || iids.includes(String(mr.iid)))
    .filter((mr) => state === null || state === "all" || mr.state === state)
    .filter((mr) => author === null || mr.author === author)
    .filter((mr) => notAuthor === null || mr.author !== notAuthor)
    .filter((mr) => assignee === null || mr.assignees.includes(assignee))
    .filter((mr) => reviewer === null || mr.reviewers.includes(reviewer))
    .filter((mr) => labels.every((one) => has(mr, one)))
    .filter((mr) => !notLabels.some((one) => has(mr, one)))
    .filter((mr) => wip === null || mr.draft === (wip === "yes"))
    .filter((mr) => source === null || mr.sourceBranch === source)
    .filter((mr) => target === null || mr.targetBranch === target)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((mr) => {
      // A list item has no head pipeline nor diff refs: GitLab gives them on the merge request alone.
      const {
        head_pipeline: _,
        diff_refs: __,
        ...item
      } = restOf(world, origin, mr, params.get("with_labels_details") === "true")
      return item
    })
  return page(found, params)
}

/** One page of a list, with GitLab's paging headers. */
const page = <A>(items: ReadonlyArray<A>, params: URLSearchParams): FakeAnswer => {
  const perPage = Math.min(100, Math.max(1, Number(params.get("per_page") ?? "20") || 20))
  const current = Math.max(1, Number(params.get("page") ?? "1") || 1)
  const slice = items.slice((current - 1) * perPage, current * perPage)
  const last = current * perPage >= items.length
  return json(slice, {
    "x-total": String(items.length),
    "x-page": String(current),
    "x-per-page": String(perPage),
    "x-next-page": last ? "" : String(current + 1),
  })
}

/** The answers about one merge request (`/projects/:id/merge_requests/:iid/…`). */
const mergeRequestAnswer = (
  world: FakeWorld,
  origin: string,
  mr: FakeMergeRequest,
  rest: ReadonlyArray<string>,
  params: URLSearchParams,
): FakeAnswer => {
  if (rest.length === 0) {
    return json(restOf(world, origin, mr, params.get("with_labels_details") === "true"))
  }
  if (rest.length === 2 && rest[0] === "discussions") {
    const found = mr.discussions.find((one) => one.id === rest[1])
    return found === undefined ? notFound : json(discussionOf(world, found))
  }
  if (rest.length !== 1) return notFound
  switch (rest[0]) {
    case "draft_notes":
      return page(
        (mr.drafts ?? []).map((draft) => draftJson(draft)),
        params,
      )
    case "approvals":
      return json(approvalsOf(world, mr))
    case "approval_state":
      return json(approvalStateOf(world, mr))
    case "diffs":
      return page(diffsOf(mr), params)
    case "reviewers":
      return json(
        mr.reviewers.map((name) => ({
          user: user(world, name),
          state:
            mr.reviewStates?.[name] ?? (mr.approvedBy.includes(name) ? "approved" : "unreviewed"),
          created_at: mr.createdAt,
        })),
      )
    case "commits": {
      const path = projectPath(world, mr.projectId)
      return page(
        (mr.commits ?? []).map((commit) => ({
          id: commit.sha,
          short_id: commit.sha.slice(0, 8),
          title: commit.title,
          author_name: world.users[commit.author] ?? commit.author,
          authored_date: commit.at,
          created_at: commit.at,
          web_url: `${origin}/${path}/-/commit/${commit.sha}`,
        })),
        params,
      )
    }
    case "discussions":
      return page(
        mr.discussions.map((discussion) => discussionOf(world, discussion)),
        params,
      )
    default:
      return notFound
  }
}

/**
 * What the fake answers `request`: 503 while it is down, 401 to any token but its own, 405 to
 * anything but a read; else what GitLab would answer the routes the plugin reads.
 */
export const answer = (world: FakeWorld, request: FakeRequest): FakeAnswer => {
  if (world.down) return { status: 503, body: { message: "503 Service Unavailable" } }
  if (request.token !== world.token) return { status: 401, body: { message: "401 Unauthorized" } }
  if (request.method !== "GET") return { status: 405, body: { message: "405 Method Not Allowed" } }
  const origin = `http://${request.host}`
  const { segments, params } = parse(request.url)
  if (segments[0] !== "api" || segments[1] !== "v4") return notFound
  const route = segments.slice(2)
  const head = route.join("/")

  if (head === "user") return json({ ...user(world, world.me), web_url: `${origin}/${world.me}` })
  if (head === "version") return json({ version: "17.6.0-sandbox", revision: "0000000" })
  if (head === "personal_access_tokens/self") {
    return json({
      name: "daive",
      scopes: world.scopes,
      expires_at: world.expiresAt,
      active: true,
      revoked: false,
    })
  }
  if (head === "merge_requests") return listOf(world, origin, params, () => true)
  // A user by their name, as GitLab finds one: whatever its case.
  if (head === "users") {
    const wanted = (params.get("username") ?? "").toLowerCase()
    return json(
      Object.keys(world.users)
        .filter((name) => name.toLowerCase() === wanted)
        .map((name) => user(world, name)),
    )
  }
  // A group's merge requests, its subgroups' included.
  if (route.length === 3 && route[0] === "groups" && route[2] === "merge_requests") {
    const group = (route[1] ?? "").toLowerCase()
    const projects = world.projects.filter((one) => one.path.toLowerCase().startsWith(`${group}/`))
    if (projects.length === 0) return notFound
    return listOf(world, origin, params, (mr) => projects.some((one) => one.id === mr.projectId))
  }
  if (route[0] !== "projects" || route[1] === undefined) return notFound
  const project = findProject(world, route[1])
  if (project === undefined) return notFound
  if (route.length === 2) {
    return json({
      id: project.id,
      name: project.path.split("/").at(-1) ?? project.path,
      path_with_namespace: project.path,
      description: null,
      default_branch: project.defaultBranch ?? "main",
      web_url: `${origin}/${project.path}`,
    })
  }
  // The labels of a project and of its groups, those whose name holds what is searched.
  if (route.length === 3 && route[2] === "labels") {
    const search = (params.get("search") ?? "").toLowerCase()
    return page(
      labelNames(world)
        .filter((name) => name.toLowerCase().includes(search))
        .map((name, index) => ({ id: index + 1, name, color: world.labelColors?.[name] ?? "" })),
      params,
    )
  }
  if (route[2] === "merge_requests") {
    if (route.length === 3) {
      return listOf(world, origin, params, (mr) => mr.projectId === project.id)
    }
    const mr = world.mergeRequests.find(
      (one) => one.projectId === project.id && String(one.iid) === route[3],
    )
    return mr === undefined
      ? notFound
      : mergeRequestAnswer(world, origin, mr, route.slice(4), params)
  }
  if (route[2] === "pipelines" && route[3] !== undefined) {
    const mr = ownerOfPipeline(world, project.id, route[3])
    if (mr === undefined) return childAnswer(world, origin, project.id, route, params)
    if (route.length === 4) {
      const pipeline = pipelineJson(world, origin, mr)
      return pipeline === null ? notFound : json(pipeline)
    }
    if (route.length === 5 && (route[4] === "jobs" || route[4] === "bridges")) {
      const triggers = route[4] === "bridges"
      const scopes = params.getAll("scope[]")
      return page(
        mr.jobs
          .filter((one) => (one.child !== undefined) === triggers)
          .filter((one) => scopes.length === 0 || scopes.includes(one.status))
          .map((one) => jobJson(world, origin, mr, one)),
        params,
      )
    }
  }
  return notFound
}

// ——— The writes the plugin sends ———

/** A write the fake took or refused: its new world (`null` when unchanged), and what it recorded. */
export interface FakeWritten {
  readonly world: FakeWorld | null
  readonly answer: FakeAnswer
  /** What was written, and on which merge request: for the sandbox to record (`FakeWrites`). */
  readonly write?: {
    readonly kind: string
    readonly mr: FakeMergeRequest
    readonly body: unknown
  }
}

const field = (body: unknown, name: string): unknown =>
  typeof body === "object" && body !== null ? Reflect.get(body, name) : undefined

interface Place {
  readonly path: string
  readonly line: number | null
  readonly oldLine: number | null
}

/**
 * Where a comment on the diff goes (`position`, as GitLab takes it): `null` on the merge request,
 * or why GitLab answers 400: SHAs that are not its `diff_refs`, a file its diff does not change, no
 * line.
 */
const placeOf = (
  mr: FakeMergeRequest,
  position: unknown,
): { readonly place: Place | null } | { readonly bad: string } => {
  if (position === undefined || position === null) return { place: null }
  const refs = diffRefsOf(mr)
  if (
    field(position, "base_sha") !== refs.base_sha ||
    field(position, "start_sha") !== refs.start_sha ||
    field(position, "head_sha") !== refs.head_sha
  ) {
    return { bad: 'Note {:line_code=>["can\'t be blank", "must be a valid line code"]}' }
  }
  const path = field(position, "new_path") ?? field(position, "old_path")
  const line = field(position, "new_line")
  const oldLine = field(position, "old_line")
  const isLine = (value: unknown) =>
    value === undefined || value === null || (typeof value === "number" && value >= 1)
  // A line of a file its diff does not change cannot be placed.
  if (
    typeof path !== "string" ||
    !diffsOf(mr).some((file) => file.new_path === path) ||
    !isLine(line) ||
    !isLine(oldLine) ||
    (typeof line !== "number" && typeof oldLine !== "number")
  ) {
    return { bad: 'Note {:line_code=>["must be a valid line code"]}' }
  }
  return {
    place: {
      path,
      line: typeof line === "number" ? line : null,
      oldLine: typeof oldLine === "number" ? oldLine : null,
    },
  }
}

const refused = (answer: FakeAnswer): FakeWritten => ({ world: null, answer })

const badRequest = (message: string): FakeWritten =>
  refused({ status: 400, body: { message: `400 Bad request - ${message}` } })

/** A new thread of mine, its first note (id `id`) at `place`. */
const threadOf = (
  id: number,
  author: string,
  text: string,
  place: Place | null,
  now: string,
): FakeDiscussion => ({
  id: shaOf(`discussion:${id}`),
  notes: [
    {
      id,
      author,
      body: text,
      resolvable: true,
      resolved: false,
      createdAt: now,
      path: place?.path ?? null,
      line: place?.line ?? null,
      ...(place?.oldLine == null ? {} : { oldLine: place.oldLine }),
    },
  ],
})

/** `mr` changed by a write at `now`, in `world`: what GitLab says of it from then on. */
const changed = (
  world: FakeWorld,
  mr: FakeMergeRequest,
  updated: FakeMergeRequest,
  now: string,
): FakeWorld => ({
  ...world,
  mergeRequests: world.mergeRequests.map((one) =>
    one === mr ? { ...updated, updatedAt: now } : one,
  ),
})

/** A write the fake took: its world, its answer, and what it records. */
const taken = (
  world: FakeWorld,
  kind: string,
  mr: FakeMergeRequest,
  body: unknown,
  answer: FakeAnswer,
): FakeWritten => ({
  world,
  answer,
  write: {
    kind,
    mr: world.mergeRequests.find((one) => one.id === mr.id) ?? mr,
    body,
  },
})

/**
 * A thread started on `mr` (`POST …/discussions`), by me: on the merge request, or on a line of a
 * file its diff changes, with a `position` whose SHAs are its `diff_refs` (GitLab answers 400
 * otherwise). The answer is the discussion as GitLab gives it.
 */
const startDiscussion = (
  world: FakeWorld,
  mr: FakeMergeRequest,
  body: unknown,
  now: string,
): FakeWritten => {
  const text = field(body, "body")
  if (typeof text !== "string" || text.trim() === "") return badRequest("body is missing")
  const placed = placeOf(mr, field(body, "position"))
  if ("bad" in placed) return badRequest(placed.bad)
  const discussion = threadOf(world.nextId, world.me, text, placed.place, now)
  const next = changed(
    { ...world, nextId: world.nextId + 1 },
    mr,
    { ...mr, discussions: [...mr.discussions, discussion] },
    now,
  )
  return taken(next, "merge_request.discussion", mr, body, {
    status: 201,
    body: discussionOf(world, discussion),
  })
}

/** A comment of mine on `mr`, outside any thread (`POST …/notes`): it cannot be resolved. */
const addNote = (world: FakeWorld, mr: FakeMergeRequest, body: unknown, now: string) => {
  const text = field(body, "body")
  if (typeof text !== "string" || text.trim() === "") return badRequest("body is missing")
  const note: FakeNote = {
    id: world.nextId,
    author: world.me,
    body: text,
    resolvable: false,
    resolved: false,
    createdAt: now,
    path: null,
    line: null,
  }
  const next = changed(
    { ...world, nextId: world.nextId + 1 },
    mr,
    { ...mr, discussions: [...mr.discussions, { id: shaOf(`note:${note.id}`), notes: [note] }] },
    now,
  )
  return taken(next, "merge_request.note", mr, body, { status: 201, body: noteJson(world, note) })
}

/** A reply of mine in the discussion `id` of `mr` (`POST …/discussions/:id/notes`). */
const reply = (
  world: FakeWorld,
  mr: FakeMergeRequest,
  id: string,
  body: unknown,
  now: string,
): FakeWritten => {
  const discussion = mr.discussions.find((one) => one.id === id)
  if (discussion === undefined) return refused(notFound)
  const text = field(body, "body")
  if (typeof text !== "string" || text.trim() === "") return badRequest("body is missing")
  const first = discussion.notes[0]
  const note: FakeNote = {
    id: world.nextId,
    author: world.me,
    body: text,
    resolvable: first?.resolvable ?? false,
    resolved: first?.resolved ?? false,
    createdAt: now,
    path: null,
    line: null,
  }
  const discussions = mr.discussions.map((one) =>
    one === discussion ? { ...one, notes: [...one.notes, note] } : one,
  )
  const next = changed({ ...world, nextId: world.nextId + 1 }, mr, { ...mr, discussions }, now)
  return taken(next, "merge_request.reply", mr, body, { status: 201, body: noteJson(world, note) })
}

/**
 * A draft note of my review (`POST …/draft_notes`), placed as a thread is: it shows in no
 * discussion until I publish it, which the fake never does.
 */
const addDraft = (world: FakeWorld, mr: FakeMergeRequest, body: unknown, now: string) => {
  const text = field(body, "note")
  if (typeof text !== "string" || text.trim() === "") return badRequest("note is missing")
  const placed = placeOf(mr, field(body, "position"))
  if ("bad" in placed) return badRequest(placed.bad)
  const draft: FakeDraftNote = {
    id: world.nextId,
    author: world.me,
    note: text,
    path: placed.place?.path ?? null,
    line: placed.place?.line ?? null,
  }
  const next = changed(
    { ...world, nextId: world.nextId + 1 },
    mr,
    { ...mr, drafts: [...(mr.drafts ?? []), draft] },
    now,
  )
  return taken(next, "merge_request.draft_note", mr, body, { status: 201, body: draftJson(draft) })
}

/** The thread `id` of `mr` resolved or reopened by me (`PUT …/discussions/:id`). */
const resolve = (
  world: FakeWorld,
  mr: FakeMergeRequest,
  id: string,
  body: unknown,
  now: string,
): FakeWritten => {
  const discussion = mr.discussions.find((one) => one.id === id)
  if (discussion === undefined) return refused(notFound)
  const resolved = field(body, "resolved")
  if (typeof resolved !== "boolean") return badRequest("resolved is missing")
  if (!discussion.notes.some((note) => note.resolvable)) {
    return badRequest("Discussion is not resolvable")
  }
  const notes = discussion.notes.map((note): FakeNote => {
    if (!note.resolvable) return note
    const { resolvedBy: _, ...rest } = note
    return resolved ? { ...rest, resolved, resolvedBy: world.me } : { ...rest, resolved }
  })
  const updated = { ...discussion, notes }
  const discussions = mr.discussions.map((one) => (one === discussion ? updated : one))
  return taken(
    changed(world, mr, { ...mr, discussions }, now),
    "merge_request.discussion_resolved",
    mr,
    body,
    { status: 200, body: discussionOf(world, updated) },
  )
}

/** The names of a comma-separated list, as GitLab splits it. */
const namesOf = (value: unknown): ReadonlyArray<string> | null =>
  typeof value === "string"
    ? value
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "")
    : null

/** The fields of a merge request the plugin may change, one at a time. */
const UPDATES = ["add_labels", "remove_labels", "reviewer_ids", "description"] as const

/**
 * `mr` updated (`PUT …/merge_requests/:iid`) on one of the fields the plugin changes: labels
 * added or removed (one the world does not have is refused, where GitLab would create it),
 * reviewers by id (one it does not know is refused; one kept alone on a single-reviewer world),
 * the description. Any other field is refused: nothing else of a merge request is Daive's to change.
 */
const update = (
  world: FakeWorld,
  origin: string,
  mr: FakeMergeRequest,
  body: unknown,
  now: string,
) => {
  const fields = typeof body === "object" && body !== null ? Object.keys(body) : []
  const [name, ...more] = fields
  if (name === undefined || more.length > 0 || !(UPDATES as ReadonlyArray<string>).includes(name)) {
    return badRequest(`the fake takes one of ${UPDATES.join(", ")}, alone`)
  }
  const value = field(body, name)
  let updated: FakeMergeRequest
  if (name === "add_labels" || name === "remove_labels") {
    const labels = namesOf(value)
    if (labels === null) return badRequest(`${name} is invalid`)
    if (name === "add_labels") {
      const unknown = labels.find((label) => !labelNames(world).includes(label))
      if (unknown !== undefined) return badRequest(`the fake has no label ${unknown}`)
      updated = { ...mr, labels: [...new Set([...mr.labels, ...labels])] }
    } else {
      updated = { ...mr, labels: mr.labels.filter((label) => !labels.includes(label)) }
    }
  } else if (name === "reviewer_ids") {
    if (!Array.isArray(value)) return badRequest("reviewer_ids is invalid")
    const byId = new Map(Object.keys(world.users).map((one) => [userIdOf(one), one]))
    const reviewers = value.map((id) => byId.get(Number(id)))
    if (reviewers.some((one) => one === undefined)) return badRequest("reviewer_ids is invalid")
    const kept = reviewers.filter((one) => one !== undefined)
    updated = { ...mr, reviewers: world.singleReviewer === true ? kept.slice(0, 1) : kept }
  } else {
    if (typeof value !== "string") return badRequest("description is invalid")
    updated = { ...mr, description: value }
  }
  const next = changed(world, mr, updated, now)
  const after = next.mergeRequests.find((one) => one.id === mr.id) ?? updated
  return taken(next, "merge_request.update", mr, body, {
    status: 200,
    body: restOf(world, origin, after),
  })
}

/**
 * `mr` approved by me at the commit `sha` (`POST …/approve`): GitLab answers 409 when its branch
 * moved past it, 401 when I approved it already.
 */
const approveAt = (world: FakeWorld, mr: FakeMergeRequest, body: unknown, now: string) => {
  const sha = field(body, "sha")
  if (sha !== undefined && sha !== diffRefsOf(mr).head_sha) {
    return refused({
      status: 409,
      body: { message: "SHA does not match HEAD of source branch" },
    })
  }
  if (mr.approvedBy.includes(world.me)) {
    return refused({ status: 401, body: { message: "401 Unauthorized" } })
  }
  const approved = { ...mr, approvedBy: [...mr.approvedBy, world.me] }
  return taken(changed(world, mr, approved, now), "merge_request.approve", mr, body, {
    status: 201,
    body: approvalsOf(world, approved),
  })
}

/**
 * The job `id` of a project's pipeline started (`POST …/jobs/:id/play`, a manual one) or run again
 * (`…/retry`, one that is over: a new job takes its place). A trigger job starts a child pipeline.
 */
const start = (
  world: FakeWorld,
  origin: string,
  projectId: number,
  id: string,
  how: "play" | "retry",
  body: unknown,
  now: string,
) => {
  const mr = world.mergeRequests.find(
    (one) => one.projectId === projectId && one.jobs.some((job) => String(job.id) === id),
  )
  const job = mr?.jobs.find((one) => String(one.id) === id)
  if (mr === undefined || job === undefined) return refused(notFound)
  if (how === "play" && job.status !== "manual") return badRequest("Unplayable Job")
  if (how === "retry" && !["success", "failed", "canceled"].includes(job.status)) {
    return refused({ status: 403, body: { message: "403 Forbidden - Job is not retryable" } })
  }
  const next = world.nextId
  const started: FakeJob = {
    ...job,
    id: how === "retry" ? next : job.id,
    status: job.child === undefined ? "pending" : "running",
    ...(job.child === undefined
      ? {}
      : {
          child: {
            id: next + 1,
            status: "running",
            jobs: [{ id: next + 2, name: "deploy", stage: "deploy", status: "running" }],
          },
        }),
  }
  const jobs = mr.jobs.map((one) => (one === job ? started : one))
  const after = changed({ ...world, nextId: next + 3 }, mr, { ...mr, jobs }, now)
  return taken(after, `job.${how}`, mr, body, {
    status: how === "play" ? 200 : 201,
    body: jobJson(world, origin, mr, started),
  })
}

/**
 * What the fake does with a write (`request` and its JSON `body`) at `now`: 503 while it is down,
 * 401 to any token but its own, 403 when its token may only read (no `api` scope), as GitLab
 * answers. It takes the routes the plugin writes with (`domain/writes.ts`), each changing its world
 * and recorded, or refused as GitLab refuses it (and as the fake does what GitLab would take but
 * the plugin never sends). Any other write is refused (405), on a path it knows, and changes
 * nothing.
 */
export const write = (
  world: FakeWorld,
  request: FakeRequest & { readonly body: unknown },
  now: string,
): FakeWritten => {
  if (world.down) return refused({ status: 503, body: { message: "503 Service Unavailable" } })
  if (request.token !== world.token) {
    return refused({ status: 401, body: { message: "401 Unauthorized" } })
  }
  if (!world.scopes.includes("api")) {
    return refused({
      status: 403,
      body: {
        error: "insufficient_scope",
        error_description:
          "The request requires higher privileges than provided by the access token.",
        scope: "api",
      },
    })
  }
  const { segments } = parse(request.url)
  const route = segments.slice(2)
  if (segments[0] !== "api" || segments[1] !== "v4" || route[0] !== "projects") {
    return refused(notFound)
  }
  const project = findProject(world, route[1] ?? "")
  if (project === undefined) return refused(notFound)
  const { method, body } = request
  const origin = `http://${request.host}`
  const notAllowed = refused({ status: 405, body: { message: "405 Method Not Allowed" } })
  const how = route[4]
  if (
    route[2] === "jobs" &&
    route.length === 5 &&
    (how === "play" || how === "retry") &&
    method === "POST"
  ) {
    return start(world, origin, project.id, route[3] ?? "", how, body, now)
  }
  if (route[2] !== "merge_requests" || route[3] === undefined) return notAllowed
  const mr = world.mergeRequests.find(
    (one) => one.projectId === project.id && String(one.iid) === route[3],
  )
  if (mr === undefined) return refused(notFound)
  const rest = route.slice(4)
  const at = `${method} ${rest.map((one, index) => (index === 1 ? ":id" : one)).join("/")}`
  switch (at) {
    case "POST discussions":
      return startDiscussion(world, mr, body, now)
    case "POST notes":
      return addNote(world, mr, body, now)
    case "POST discussions/:id/notes":
      return reply(world, mr, rest[1] ?? "", body, now)
    case "POST draft_notes":
      return addDraft(world, mr, body, now)
    case "PUT discussions/:id":
      return resolve(world, mr, rest[1] ?? "", body, now)
    case "PUT ":
      return update(world, origin, mr, body, now)
    case "POST approve":
      return approveAt(world, mr, body, now)
    default:
      return notAllowed
  }
}

/** The token of a request, from either header GitLab accepts. */
export const tokenOf = (headers: Readonly<Record<string, string | undefined>>): string | null => {
  const bearer = headers.authorization
  if (bearer?.startsWith("Bearer ")) return bearer.slice("Bearer ".length)
  return headers["private-token"] ?? null
}
