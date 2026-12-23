import type { Reference } from "../shared/reference.ts"
import { answerGraphQL } from "./graphql.ts"
import {
  type FakeIssue,
  type FakePull,
  type FakeReview,
  type FakeThread,
  type FakeWorld,
  headOf,
  issueIdOf,
  POINTS_AN_HOUR,
  pullIdOf,
} from "./state.ts"

/**
 * The fake GitHub's answers, as pure functions of its world and a request: GraphQL (`graphql.ts`),
 * the few reads the plugin makes over REST, and the writes of its closed list, each changing the
 * world as GitHub would or refused as GitHub refuses it. Any other path is a 404.
 */

export interface FakeRequest {
  readonly method: string
  /** Path and query, as the server received them (`/api/v3/repos/acme/api/pulls/42/files`). */
  readonly url: string
  /** The bearer. */
  readonly token: string | null
  /** The `Host` header: the links it gives point back at it. */
  readonly host: string
  readonly body: unknown
  /** Epoch milliseconds. */
  readonly now: number
}

/** A write it took, for the sandbox to record (`FakeWrites`). */
export interface FakeWrite {
  readonly kind: string
  readonly entity: { readonly kind: "pull_request" | "issue"; readonly id: string }
  readonly body: unknown
}

export interface FakeAnswer {
  readonly status: number
  readonly body: unknown
  readonly headers?: Readonly<Record<string, string>>
  /** The world a write leaves. */
  readonly world?: FakeWorld
  readonly write?: FakeWrite
}

const ok = (body: unknown): FakeAnswer => ({ status: 200, body })
const failed = (status: number, message: string): FakeAnswer => ({ status, body: { message } })
const notFound = failed(404, "Not Found")
const invalid = (message: string) => failed(422, `Validation Failed: ${message}`)

const field = (body: unknown, name: string): unknown =>
  typeof body === "object" && body !== null ? Reflect.get(body, name) : undefined
const textOf = (body: unknown, name: string): string => {
  const value = field(body, name)
  return typeof value === "string" ? value : ""
}
const textsOf = (body: unknown, name: string): ReadonlyArray<string> => {
  const value = field(body, name)
  return Array.isArray(value) ? value.filter((one) => typeof one === "string") : []
}

/** One page of a list, its `Link` header saying whether another comes. */
const page = <A>(items: ReadonlyArray<A>, params: URLSearchParams): FakeAnswer => {
  const size = Math.min(100, Math.max(1, Number(params.get("per_page") ?? "30") || 30))
  const at = Math.max(1, Number(params.get("page") ?? "1") || 1)
  const more = at * size < items.length
  return {
    ...ok(items.slice((at - 1) * size, at * size)),
    headers: { link: more ? `<?page=${at + 1}>; rel="next"` : '<?page=1>; rel="first"' },
  }
}

/** The hunk of a changed file: a line before, those deleted, those added, a line after. */
const patchOf = (file: FakePull["files"][number]) =>
  [
    `@@ -1,${file.deletions + 2} +1,${file.additions + 2} @@`,
    " // unchanged",
    ...Array.from({ length: file.deletions }, (_, at) => `-old line ${at + 1}`),
    ...Array.from({ length: file.additions }, (_, at) => `+new line ${at + 1}`),
    " // unchanged",
  ].join("\n")

/** The last line of a file its diff shows, as the pull request leaves it. */
const lastLineOf = (file: FakePull["files"][number]) => file.additions + 2

const sameItem = (ref: Reference) => (one: Reference) =>
  one.repository.toLowerCase() === ref.repository.toLowerCase() && one.number === ref.number

/** The reads of a repository, over REST. */
const readRepository = (
  world: FakeWorld,
  origin: string,
  repository: string,
  route: ReadonlyArray<string>,
  params: URLSearchParams,
): FakeAnswer => {
  const [what, id, part] = route
  const pulls = world.pulls.filter((one) => one.repository === repository)
  if (what === "labels" && id !== undefined && route.length === 2) {
    const name = Object.keys(world.labels).find((one) => one.toLowerCase() === id.toLowerCase())
    return name === undefined ? notFound : ok({ name, color: world.labels[name] })
  }
  if (what === "pulls" && route.length === 3) {
    const pull = pulls.find((one) => String(one.number) === id)
    if (pull === undefined) return notFound
    if (part === "commits") {
      // GitHub gives them the oldest first.
      return page(
        pull.commits.toReversed().map((commit) => ({
          sha: commit.sha,
          html_url: `${origin}/${repository}/commit/${commit.sha}`,
          commit: {
            message: commit.title,
            author: { name: world.users[commit.author] ?? commit.author, date: commit.at },
          },
        })),
        params,
      )
    }
    if (part === "files") {
      return page(
        pull.files.map((file) => ({
          filename: file.path,
          status: "modified",
          additions: file.additions,
          deletions: file.deletions,
          patch: patchOf(file),
        })),
        params,
      )
    }
    return notFound
  }
  // What a token that reads no check reads instead.
  if (what === "actions" && id === "runs") {
    const wanted = params.get("head_sha")
    if (route.length === 2) {
      const runs = pulls
        .filter((one) => headOf(one) === wanted && one.checks.some((c) => c.workflow !== null))
        .map((one) => ({ id: one.runId, name: "CI" }))
      return ok({ total_count: runs.length, workflow_runs: runs })
    }
    const pull = pulls.find((one) => String(one.runId) === part)
    if (pull === undefined || route[3] !== "jobs") return notFound
    const jobs = pull.checks.flatMap((one, index) =>
      one.workflow === null
        ? []
        : [
            {
              id: pull.runId * 10 + index,
              name: one.name,
              status:
                one.endedAt !== null
                  ? "completed"
                  : one.status === "running"
                    ? "in_progress"
                    : "queued",
              conclusion: one.endedAt === null ? null : one.status,
              html_url: `${origin}/${repository}/actions/runs/${pull.runId}`,
              started_at: one.startedAt,
              completed_at: one.endedAt,
            },
          ],
    )
    return ok({ total_count: jobs.length, jobs })
  }
  if (what === "commits" && part === "status") {
    const statuses = pulls
      .filter((one) => headOf(one) === id)
      .flatMap((pull) => pull.checks)
      .filter((one) => one.workflow === null)
      .map((one, index) => ({
        id: index + 1,
        context: one.name,
        state: one.endedAt === null ? "pending" : one.status,
        description: null,
        target_url: null,
        created_at: one.endedAt ?? one.startedAt,
      }))
    return ok({ total_count: statuses.length, statuses })
  }
  return notFound
}

// ——— The writes ———

/** A pull request or an issue: for GitHub, both are issues. */
type Item =
  | { readonly kind: "pull_request"; readonly held: FakePull }
  | { readonly kind: "issue"; readonly held: FakeIssue }

const itemAt = (world: FakeWorld, ref: Reference): Item | null => {
  const pull = world.pulls.find(sameItem(ref))
  if (pull !== undefined) return { kind: "pull_request", held: pull }
  const issue = world.issues.find(sameItem(ref))
  return issue === undefined ? null : { kind: "issue", held: issue }
}

/** What an issue and a pull request both have, changed the same way. */
type Shared = Pick<FakePull & FakeIssue, "assignees" | "body" | "comments" | "labels" | "title">

/** The world with `item` changed by `patch` at `now`, and the ids it took. */
const changed = (
  world: FakeWorld,
  item: Item,
  patch: Partial<Shared> | Partial<FakePull> | Partial<FakeIssue>,
  now: string,
  ids = 0,
): FakeWorld => {
  const next = { ...patch, updatedAt: now }
  return {
    ...world,
    nextId: world.nextId + ids,
    pulls: world.pulls.map((one) =>
      one === item.held ? { ...one, ...(next as Partial<FakePull>) } : one,
    ),
    issues: world.issues.map((one) =>
      one === item.held ? { ...one, ...(next as Partial<FakeIssue>) } : one,
    ),
  }
}

/** A write it took: its world, its answer, what it records. */
const taken = (
  world: FakeWorld,
  item: Item,
  what: string,
  sent: unknown,
  status: number,
  body: unknown,
): FakeAnswer => ({
  status,
  body,
  world,
  write: {
    kind: `${item.kind}.${what}`,
    entity: {
      kind: item.kind,
      id: item.kind === "issue" ? issueIdOf(item.held) : pullIdOf(item.held),
    },
    body: sent,
  },
})

const EVENTS = {
  APPROVE: "APPROVED",
  REQUEST_CHANGES: "CHANGES_REQUESTED",
  COMMENT: "COMMENTED",
} as const

/**
 * A review with all its comments (`POST …/reviews`): refused whole for one line that is not in the
 * diff, for a verdict of mine on my own pull request, and while a draft of mine is there.
 */
const review = (world: FakeWorld, item: Item, request: FakeRequest, url: string): FakeAnswer => {
  if (item.kind !== "pull_request") return notFound
  const { held: pull } = item
  const now = new Date(request.now).toISOString()
  const event = field(request.body, "event")
  const text = textOf(request.body, "body")
  if (
    event !== undefined &&
    event !== "APPROVE" &&
    event !== "REQUEST_CHANGES" &&
    event !== "COMMENT"
  )
    return invalid("event")
  const state = event === undefined ? "PENDING" : EVENTS[event]
  if (!pull.commits.some((one) => one.sha === field(request.body, "commit_id"))) {
    return invalid("commit_id is not part of the pull request")
  }
  if (pull.author === world.me && (event === "APPROVE" || event === "REQUEST_CHANGES")) {
    return invalid("Can not approve or request changes on your own pull request")
  }
  if (pull.reviews.some((one) => one.author === world.me && one.state === "PENDING")) {
    return invalid("User can only have one pending review per pull request")
  }
  const sent = field(request.body, "comments")
  const comments = Array.isArray(sent) ? sent : []
  if (
    text === "" &&
    (event === "REQUEST_CHANGES" || (event === "COMMENT" && comments.length === 0))
  ) {
    return invalid("body")
  }
  const threads: Array<FakeThread> = []
  for (const [index, one] of comments.entries()) {
    const path = textOf(one, "path")
    const line = field(one, "line")
    const file = pull.files.find((held) => held.path === path)
    if (file === undefined || typeof line !== "number" || line < 1 || line > lastLineOf(file)) {
      return invalid("Pull request review thread line must be part of the diff")
    }
    const id = world.nextId + 1 + index
    threads.push({
      id: `PRRT_${id}`,
      path,
      line,
      resolvedBy: null,
      ...(state === "PENDING" ? { pending: true } : {}),
      notes: [{ id, author: world.me, body: textOf(one, "body"), at: now }],
    })
  }
  const written: FakeReview = { id: world.nextId, author: world.me, state, body: text, at: now }
  return taken(
    changed(
      world,
      item,
      {
        reviews: [...pull.reviews, written],
        threads: [...pull.threads, ...threads],
        // Once I reviewed, nobody waits for me any more.
        requested:
          state === "PENDING" ? pull.requested : pull.requested.filter((one) => one !== world.me),
      },
      now,
      1 + threads.length,
    ),
    item,
    "review",
    request.body,
    200,
    { id: written.id, html_url: `${url}#pullrequestreview-${written.id}` },
  )
}

const CLOSE_REASONS = {
  completed: "COMPLETED",
  not_planned: "NOT_PLANNED",
  duplicate: "DUPLICATE",
} as const

/** The description, or the state, of a pull request or an issue (`PATCH`). */
const update = (world: FakeWorld, item: Item, request: FakeRequest, url: string): FakeAnswer => {
  const now = new Date(request.now).toISOString()
  const body = field(request.body, "body")
  if (typeof body === "string") {
    return taken(changed(world, item, { body }, now), item, "description", request.body, 200, {
      html_url: url,
      state: item.held.state === "OPEN" ? "open" : "closed",
    })
  }
  const state = field(request.body, "state")
  const reason = field(request.body, "state_reason")
  if (state !== "open" && state !== "closed") return invalid("state")
  const closing =
    reason === "not_planned" || reason === "duplicate" ? CLOSE_REASONS[reason] : "COMPLETED"
  const patch: Partial<FakeIssue> =
    state === "open"
      ? { state: "OPEN", reason: "REOPENED", closedAt: null }
      : { state: "CLOSED", reason: closing, closedAt: now }
  return taken(changed(world, item, patch, now), item, "state", request.body, 200, {
    html_url: url,
    state,
  })
}

const writeRepository = (
  world: FakeWorld,
  origin: string,
  repository: string,
  route: ReadonlyArray<string>,
  request: FakeRequest,
): FakeAnswer => {
  const now = new Date(request.now).toISOString()
  const [what, id, part, more, last] = route
  const does = `${request.method} ${[what, ":id", ...route.slice(2, 3)].join("/")}`
  if (request.method === "POST" && what === "actions" && more === "rerun-failed-jobs") {
    const pull = world.pulls.find((one) => String(one.runId) === part)
    if (pull === undefined) return notFound
    const item: Item = { kind: "pull_request", held: pull }
    const again = pull.checks.map((one) =>
      one.workflow !== null && one.status === "failure"
        ? { ...one, status: "queued" as const, startedAt: now, endedAt: null }
        : one,
    )
    if (again.every((one, index) => one === pull.checks[index])) {
      return failed(403, "This workflow run cannot be retried")
    }
    return taken(changed(world, item, { checks: again }, now), item, "rerun", request.body, 201, {})
  }
  const item = itemAt(world, { repository, number: Number(id) })
  if (item === null || (what === "pulls" && item.kind === "issue")) return notFound
  const { held } = item
  const url = `${origin}/${repository}/${item.kind === "issue" ? "issues" : "pull"}/${held.number}`
  switch (does) {
    case "POST pulls/:id/reviews":
      return review(world, item, request, url)
    case "POST issues/:id/comments": {
      const body = textOf(request.body, "body")
      if (body.trim() === "") return invalid("body")
      const comment = { id: world.nextId, author: world.me, body, at: now }
      return taken(
        changed(world, item, { comments: [...held.comments, comment] }, now, 1),
        item,
        "comment",
        request.body,
        201,
        { id: comment.id, html_url: `${url}#issuecomment-${comment.id}` },
      )
    }
    case "POST pulls/:id/comments": {
      if (item.kind !== "pull_request" || last !== "replies") return notFound
      const target = item.held.threads.find((one) => String(one.notes[0]?.id) === more)
      if (target === undefined) return notFound
      const reply = {
        id: world.nextId,
        author: world.me,
        body: textOf(request.body, "body"),
        at: now,
      }
      if (reply.body.trim() === "") return invalid("body")
      const threads = item.held.threads.map((one) =>
        one === target ? { ...one, notes: [...one.notes, reply] } : one,
      )
      return taken(changed(world, item, { threads }, now, 1), item, "reply", request.body, 201, {
        id: reply.id,
        html_url: `${url}#discussion_r${reply.id}`,
      })
    }
    case "POST issues/:id/labels":
    case "DELETE issues/:id/labels": {
      const removed = request.method === "DELETE" ? more : undefined
      if (removed !== undefined && !held.labels.includes(removed)) return notFound
      const labels =
        removed === undefined
          ? [...new Set([...held.labels, ...textsOf(request.body, "labels")])]
          : held.labels.filter((one) => one !== removed)
      return taken(
        changed(world, item, { labels }, now),
        item,
        removed === undefined ? "labels" : "unlabel",
        removed === undefined ? request.body : { label: removed },
        200,
        labels.map((name) => ({ name })),
      )
    }
    case "POST pulls/:id/requested_reviewers": {
      if (item.kind !== "pull_request") return notFound
      const people = textsOf(request.body, "reviewers")
      const owner = repository.split("/")[0] ?? ""
      const teams = textsOf(request.body, "team_reviewers").map((one) => `${owner}/${one}`)
      if (people.some((one) => world.users[one] === undefined || one === held.author)) {
        return invalid("Reviews may only be requested from collaborators")
      }
      if (teams.some((one) => world.teams[one] === undefined)) return invalid("team_reviewers")
      const requested = [...new Set([...item.held.requested, ...people, ...teams])]
      return taken(changed(world, item, { requested }, now), item, "reviewers", request.body, 201, {
        requested_reviewers: requested
          .filter((one) => !one.includes("/"))
          .map((login) => ({ login })),
        requested_teams: requested
          .filter((one) => one.includes("/"))
          .map((one) => ({ slug: one.split("/")[1] ?? "" })),
      })
    }
    case "POST issues/:id/assignees": {
      // Someone it does not know is left out in silence, as GitHub does.
      const known = textsOf(request.body, "assignees").filter(
        (one) => world.users[one] !== undefined,
      )
      const assignees = [...new Set([...held.assignees, ...known])]
      return taken(changed(world, item, { assignees }, now), item, "assignees", request.body, 201, {
        assignees: assignees.map((login) => ({ login })),
      })
    }
    case "PATCH pulls/:id":
    case "PATCH issues/:id":
      return update(world, item, request, url)
    default:
      return notFound
  }
}

/** The headers of every answer: the points left of the hour, and what the token is. */
const headersOf = (world: FakeWorld, graphql: boolean) => ({
  "x-ratelimit-limit": String(POINTS_AN_HOUR),
  "x-ratelimit-remaining": String(world.points.left),
  "x-ratelimit-reset": String(Math.ceil(world.points.resetAt / 1000)),
  "x-ratelimit-resource": graphql ? "graphql" : "core",
  // A fine-grained token says no scope.
  ...(world.fineGrained ? {} : { "x-oauth-scopes": "repo, read:org" }),
  "github-authentication-token-expiration": `${world.expiresAt.slice(0, 19).replace("T", " ")} UTC`,
})

/**
 * What the fake answers `request`: 503 while it is down, 401 to any token but its own, its limit
 * once its points are spent (a 403 over REST, a 200 with an error over GraphQL), else what GitHub
 * would.
 */
export const answer = (held: FakeWorld, request: FakeRequest): FakeAnswer => {
  if (held.down) return failed(503, "Service Unavailable")
  if (request.token !== held.token) return failed(401, "Bad credentials")
  // A new hour: its points are whole again.
  const world =
    held.points.resetAt > request.now
      ? held
      : { ...held, points: { left: POINTS_AN_HOUR, resetAt: request.now + 3_600_000 } }
  const origin = `http://${request.host}`
  const [path = "", query = ""] = request.url.split("?", 2)
  const segments = path
    .split("/")
    .filter((one) => one !== "")
    .map(decodeURIComponent)
  const graphql = segments.join("/") === "api/graphql"
  const spent = world.points.left <= 0
  const found = ((): FakeAnswer => {
    if (graphql) {
      if (request.method !== "POST") return notFound
      return spent
        ? ok({ errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] })
        : answerGraphQL(world, origin, request)
    }
    if (segments[0] !== "api" || segments[1] !== "v3" || segments[2] !== "repos") return notFound
    if (spent) return failed(403, "API rate limit exceeded")
    const name = `${segments[3]}/${segments[4]}`.toLowerCase()
    const repository = world.repositories.find((one) => one.name.toLowerCase() === name)?.name
    if (repository === undefined) return notFound
    const route = segments.slice(5)
    return request.method === "GET"
      ? readRepository(world, origin, repository, route, new URLSearchParams(query))
      : writeRepository(world, origin, repository, route, request)
  })()
  return {
    ...found,
    ...(found.world === undefined && world !== held ? { world } : {}),
    headers: { ...headersOf(world, graphql), ...found.headers },
  }
}
