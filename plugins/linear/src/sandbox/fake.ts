import { complexityOf, QUERY_POINTS_AT_MOST } from "../shared/complexity.ts"
import { CLOSED_TYPES } from "../shared/model.ts"
import { commentsOf, FAKE_KEY, type FakeIssue, type FakeLinear } from "./world.ts"

/**
 * The fake Linear's answers, as pure functions of its world and a request: `POST /graphql`,
 * answered by `operationName`, with no GraphQL library. It counts each query's points by Linear's
 * rule, sets `X-RateLimit-*` and `X-Complexity`, refuses a query too heavy and a filter operator it
 * does not know, and answers 200 with `errors` as Linear does. A mutation it takes is noted.
 */

export interface FakeRequest {
  readonly authorization: string | null
  readonly body: unknown
  readonly now: number
}

export interface FakeAnswer {
  readonly status: number
  readonly body: unknown
  readonly headers: Readonly<Record<string, string>>
  /** The world after the request: its hour's budget, a mutation's change. */
  readonly world: FakeLinear
  /** What it was asked, for the tests' count. */
  readonly asked: { readonly operation: string; readonly after: string | null } | null
  /** A mutation it took. */
  readonly wrote: { readonly operation: string; readonly variables: unknown } | null
}

const REQUESTS_AN_HOUR = 2_500
const POINTS_AN_HOUR = 3_000_000
const HOUR = 3_600_000

/** A comparator's operators the fake knows, as Linear names them. */
const OPERATORS = new Set(["eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "null"])

class UnknownFilter extends Error {}

/** The state types of a closed issue, which no view of the fake holds. */
const CLOSED: ReadonlySet<string> = new Set(CLOSED_TYPES)

const errors = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] })

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

/** Whether `value` passes `comparator` (`{ in: [...] }`, `{ gt: "…" }`, `{ null: true }`). */
const compare = (value: unknown, comparator: unknown): boolean =>
  Object.entries(record(comparator)).every(([op, expected]) => {
    if (!OPERATORS.has(op)) throw new UnknownFilter(op)
    switch (op) {
      case "eq":
        return value === expected
      case "neq":
        return value !== expected
      case "in":
        return Array.isArray(expected) && expected.includes(value)
      case "nin":
        return Array.isArray(expected) && !expected.includes(value)
      case "null":
        return (value === null || value === undefined) === expected
      default: {
        if (typeof value !== "string" || typeof expected !== "string") return false
        const [a, b] = [Date.parse(value), Date.parse(expected)]
        return op === "gt" ? a > b : op === "gte" ? a >= b : op === "lt" ? a < b : a <= b
      }
    }
  })

const stateOf = (world: FakeLinear, issue: FakeIssue) =>
  world.teams.flatMap((team) => team.states).find((state) => state.id === issue.state)

const teamOf = (world: FakeLinear, issue: FakeIssue) =>
  world.teams.find((team) => team.id === issue.team)

/** Whether `issue` passes Linear's `filter`; an operator or a field it does not know throws. */
const passes = (world: FakeLinear, issue: FakeIssue, filter: unknown): boolean =>
  Object.entries(record(filter)).every(([field, condition]) => {
    switch (field) {
      case "and":
        return Array.isArray(condition) && condition.every((one) => passes(world, issue, one))
      case "or":
        return Array.isArray(condition) && condition.some((one) => passes(world, issue, one))
      case "id":
        return compare(issue.id, condition)
      case "number":
        return compare(issue.number, condition)
      case "updatedAt":
      case "completedAt":
      case "canceledAt":
        return compare(issue[field], condition)
      case "team": {
        const team = teamOf(world, issue)
        return Object.entries(record(condition)).every(([key, comparator]) => {
          if (key !== "id" && key !== "key") throw new UnknownFilter(`team.${key}`)
          return compare(team?.[key], comparator)
        })
      }
      case "assignee":
        return Object.entries(record(condition)).every(([key, comparator]) => {
          if (key === "isMe") return compare(issue.assignee === world.me, comparator)
          if (key === "id") return compare(issue.assignee, comparator)
          throw new UnknownFilter(`assignee.${key}`)
        })
      case "state":
        return Object.entries(record(condition)).every(([key, comparator]) => {
          if (key !== "type") throw new UnknownFilter(`state.${key}`)
          return compare(stateOf(world, issue)?.type, comparator)
        })
      default:
        throw new UnknownFilter(field)
    }
  })

const userNode = (world: FakeLinear, id: string | null) => {
  const user = world.users.find((one) => one.id === id)
  return user === undefined
    ? null
    : { id: user.id, name: user.name, displayName: user.displayName, isMe: user.id === world.me }
}

const keyOf = (world: FakeLinear, issue: FakeIssue) =>
  `${teamOf(world, issue)?.key ?? "X"}-${issue.number}`

/** An issue as `ISSUE_FIELDS` asks it: the fake gives every field, whatever was asked. */
const issueNode = (world: FakeLinear, issue: FakeIssue) => {
  const team = teamOf(world, issue)
  const state = stateOf(world, issue)
  const key = keyOf(world, issue)
  const parent = world.issues.find((one) => one.id === issue.parent)
  return {
    id: issue.id,
    identifier: key,
    title: issue.title,
    url: `https://linear.app/${world.organization.urlKey}/issue/${key}`,
    description: issue.description,
    priority: issue.priority,
    branchName: `${world.users.find((one) => one.id === world.me)?.displayName ?? "me"}/${key.toLowerCase()}-${issue.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40)}`,
    createdAt: issue.createdAt,
    updatedAt: issue.updatedAt,
    estimate: issue.estimate,
    dueDate: issue.dueDate,
    completedAt: issue.completedAt,
    canceledAt: issue.canceledAt,
    archivedAt: issue.archivedAt,
    state: {
      id: state?.id ?? issue.state,
      name: state?.name ?? "?",
      type: state?.type ?? "backlog",
    },
    team: { id: issue.team, key: team?.key ?? "X" },
    assignee: userNode(world, issue.assignee),
    labels: {
      nodes: world.labels
        .filter((label) => issue.labels.includes(label.id))
        .map((label) => ({ id: label.id, name: label.name })),
    },
    cycle: issue.inCycle && team?.cycle != null ? team.cycle : null,
    project: world.projects.find((project) => project.id === issue.project) ?? null,
    parent: parent === undefined ? null : { id: parent.id, identifier: keyOf(world, parent) },
    attachments: { nodes: issue.attachments },
    inverseRelations: {
      nodes: issue.blockedBy.flatMap((id) => {
        const blocker = world.issues.find((one) => one.id === id)
        return blocker === undefined
          ? []
          : [
              {
                type: "blocks",
                issue: {
                  id: blocker.id,
                  identifier: keyOf(world, blocker),
                  state: { type: stateOf(world, blocker)?.type ?? "backlog" },
                },
              },
            ]
      }),
    },
  }
}

/** The page size a query names for its issues, `fallback` when it names none. */
const firstOf = (query: string, fallback: number) => {
  const match = /issues\([^)]*first:\s*(\d+)/.exec(query)
  return match === null ? fallback : Number(match[1])
}

/** One page of `items` after the id `after`, Linear's way. */
const page = <A extends { readonly id: string }>(
  items: ReadonlyArray<A>,
  after: string | null,
  size: number,
) => {
  const from = after === null ? 0 : items.findIndex((one) => one.id === after) + 1
  const nodes = items.slice(from, from + size)
  const more = from + size < items.length
  return { nodes, pageInfo: { hasNextPage: more, endCursor: nodes.at(-1)?.id ?? null } }
}

/** The issues `filter` keeps, the latest change first; archived ones only when asked. */
const issuesOf = (world: FakeLinear, filter: unknown, archived: boolean) =>
  world.issues
    .filter((issue) => (archived || issue.archivedAt === null) && passes(world, issue, filter))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))

/** What an operation answers, as Linear's `data`. */
const dataOf = (
  world: FakeLinear,
  operation: string,
  query: string,
  variables: Readonly<Record<string, unknown>>,
) => {
  const after = typeof variables.after === "string" ? variables.after : null
  switch (operation) {
    case "Viewer": {
      const me = userNode(world, world.me)
      return {
        viewer: { id: me?.id, name: me?.name, displayName: me?.displayName },
        organization: world.organization,
      }
    }
    case "Teams":
      return {
        teams: {
          nodes: world.teams.map((team) => ({
            id: team.id,
            key: team.key,
            name: team.name,
            states: { nodes: team.states },
            activeCycle: team.cycle,
            gitAutomationStates: {
              nodes: [
                {
                  event: "start",
                  state: team.states.find((state) => state.type === "started") ?? null,
                },
              ],
            },
          })),
        },
      }
    case "Labels":
      return {
        issueLabels: page(
          world.labels.map((label) => ({
            ...label,
            team: label.team === null ? null : { id: label.team },
          })),
          after,
          250,
        ),
      }
    case "Organization":
      return {
        viewer: {
          teams: {
            nodes: world.teams
              .filter((team) => team.members.includes(world.me))
              .map((team) => ({ id: team.id, key: team.key })),
          },
        },
        projects: { nodes: world.projects },
        customViews: {
          nodes: world.views.map((view) => ({
            id: view.id,
            name: view.name,
            shared: true,
            team: view.team === null ? null : { key: view.team },
          })),
        },
      }
    case "Members": {
      const team = world.teams.find((one) => one.id === variables.team)
      if (team === undefined) return null
      return {
        team: {
          members: {
            nodes: team.members.flatMap((id) =>
              [userNode(world, id)].filter((one) => one !== null),
            ),
          },
        },
      }
    }
    case "CopyIssues":
      return {
        issues: page(
          issuesOf(world, variables.filter, false).map((issue) => issueNode(world, issue)),
          after,
          firstOf(query, 50),
        ),
      }
    case "IssueIds":
      return {
        issues: page(
          issuesOf(world, variables.filter, false).map((issue) => ({
            id: issue.id,
            updatedAt: issue.updatedAt,
          })),
          after,
          firstOf(query, 250),
        ),
      }
    case "IssueChanges":
      return {
        issues: page(
          issuesOf(world, variables.filter, true).map((issue) => issueNode(world, issue)),
          after,
          firstOf(query, 250),
        ),
      }
    case "IssuesById":
      return {
        issues: {
          nodes: issuesOf(world, variables.filter, true)
            .slice(0, 50)
            .map((issue) => issueNode(world, issue)),
        },
      }
    case "IssueByKey":
      return {
        issues: {
          nodes: issuesOf(world, variables.filter, false)
            .slice(0, 1)
            .map((issue) => issueNode(world, issue)),
        },
      }
    case "Comments": {
      const issue = world.issues.find(
        (one) =>
          one.archivedAt === null &&
          (one.id === variables.id || keyOf(world, one) === variables.id),
      )
      if (issue === undefined) return null
      const key = keyOf(world, issue)
      return {
        issue: {
          id: issue.id,
          comments: {
            nodes: [
              ...commentsOf(issue),
              ...(world.comments ?? []).filter((one) => one.issue === issue.id),
            ].map((comment) => ({
              id: comment.id,
              body: comment.body,
              createdAt: comment.createdAt,
              url: `https://linear.app/${world.organization.urlKey}/issue/${key}#comment-${comment.id}`,
              user: { name: comment.author },
              botActor: null,
              externalUser: null,
            })),
          },
          children: {
            nodes: world.issues
              .filter((one) => one.parent === issue.id && one.archivedAt === null)
              .map((one) => {
                const state = stateOf(world, one)
                return {
                  id: one.id,
                  identifier: keyOf(world, one),
                  title: one.title,
                  state: { name: state?.name ?? "?", type: state?.type ?? "backlog" },
                }
              }),
          },
        },
      }
    }
    case "Notifications":
      return {
        notifications: {
          nodes: (world.notifications ?? []).map((one) => ({
            id: one.id,
            type: one.type,
            createdAt: one.createdAt,
            issue: { id: one.issue },
          })),
        },
      }
    case "ViewIssues": {
      const view = world.views.find((one) => one.id === variables.view)
      if (view === undefined) return null
      const held = issuesOf(world, variables.filter, false).filter(
        (issue) =>
          !CLOSED.has(stateOf(world, issue)?.type ?? "backlog") &&
          (view.team === null || teamOf(world, issue)?.key === view.team) &&
          (view.labels.length === 0 || issue.labels.some((label) => view.labels.includes(label))),
      )
      return {
        customView: {
          issues: page(
            held.map((issue) => ({ id: issue.id })),
            after,
            firstOf(query, 250),
          ),
        },
      }
    }
    default:
      return undefined
  }
}

const strings = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

/**
 * What a mutation does to the world, and what Linear answers it; `missing` when it names an issue
 * or a team the world does not have, `unknown` for a mutation Linear would not know.
 */
const mutationOf = (
  world: FakeLinear,
  operation: string,
  variables: Readonly<Record<string, unknown>>,
  now: number,
): { readonly world: FakeLinear; readonly data: unknown } | "missing" | "unknown" => {
  const at = new Date(now).toISOString()
  const input = record(variables.input)
  const touch = (id: unknown, change: (issue: FakeIssue) => FakeIssue) => {
    const found = world.issues.find((one) => one.id === id && one.archivedAt === null)
    if (found === undefined) return null
    return {
      ...world,
      issues: world.issues.map((one) =>
        one.id === found.id ? { ...change(one), updatedAt: at } : one,
      ),
    }
  }
  switch (operation) {
    case "issueUpdate": {
      const changed = touch(variables.id, (issue) => {
        const team = teamOf(world, issue)
        const state =
          typeof input.stateId === "string"
            ? team?.states.find((one) => one.id === input.stateId)
            : undefined
        const labels = issue.labels
          .filter((id) => !strings(input.removedLabelIds).includes(id))
          .concat(strings(input.addedLabelIds).filter((id) => !issue.labels.includes(id)))
        return {
          ...issue,
          ...(state === undefined
            ? {}
            : {
                state: state.id,
                completedAt: state.type === "completed" ? at : null,
                canceledAt: state.type === "canceled" || state.type === "duplicate" ? at : null,
              }),
          ...("assigneeId" in input
            ? { assignee: typeof input.assigneeId === "string" ? input.assigneeId : null }
            : {}),
          ...(typeof input.priority === "number" ? { priority: input.priority } : {}),
          ...(typeof input.title === "string" ? { title: input.title } : {}),
          ...(typeof input.estimate === "number" ? { estimate: input.estimate } : {}),
          ...(typeof input.description === "string" ? { description: input.description } : {}),
          labels,
        }
      })
      return changed === null
        ? "missing"
        : { world: changed, data: { issueUpdate: { success: true } } }
    }
    case "commentCreate": {
      const changed = touch(input.issueId, (issue) => issue)
      if (changed === null || typeof input.body !== "string") return "missing"
      const comments = world.comments ?? []
      const me = world.users.find((one) => one.id === world.me)
      return {
        world: {
          ...changed,
          comments: [
            ...comments,
            {
              id: `comment-${comments.length + 1}`,
              issue: String(input.issueId),
              body: input.body,
              createdAt: at,
              author: me?.name ?? "",
            },
          ],
        },
        data: { commentCreate: { success: true } },
      }
    }
    case "issueCreate": {
      const team = world.teams.find((one) => one.id === input.teamId)
      if (team === undefined || typeof input.title !== "string") return "missing"
      const number =
        Math.max(
          0,
          ...world.issues.filter((one) => one.team === team.id).map((one) => one.number),
        ) + 1
      const id =
        typeof input.id === "string" ? input.id : `issue-${team.key.toLowerCase()}-${number}`
      const state = team.states.find((one) => one.type === "unstarted") ?? team.states[0]
      const issue: FakeIssue = {
        id,
        team: team.id,
        number,
        title: input.title,
        description: typeof input.description === "string" ? input.description : null,
        priority: 0,
        state: state?.id ?? "",
        assignee: null,
        labels: [],
        inCycle: false,
        project: null,
        parent: typeof input.parentId === "string" ? input.parentId : null,
        estimate: null,
        dueDate: null,
        blockedBy: [],
        attachments: [],
        createdAt: at,
        updatedAt: at,
        completedAt: null,
        canceledAt: null,
        archivedAt: null,
      }
      return {
        world: { ...world, issues: [...world.issues, issue] },
        data: {
          issueCreate: { success: true, issue: { id, identifier: `${team.key}-${number}` } },
        },
      }
    }
    case "attachmentLinkURL": {
      const url = variables.url
      if (typeof url !== "string") return "missing"
      const title = typeof variables.title === "string" ? variables.title : url
      const changed = touch(variables.issueId, (issue) => ({
        ...issue,
        attachments: issue.attachments.some((one) => one.url === url)
          ? issue.attachments
          : [...issue.attachments, { url, title }],
      }))
      return changed === null
        ? "missing"
        : { world: changed, data: { attachmentLinkURL: { success: true } } }
    }
    default:
      return "unknown"
  }
}

/** The world's hour, started again once it is over. */
const hourOf = (world: FakeLinear, now: number): FakeLinear["used"] =>
  now >= world.used.resetAt ? { requests: 0, points: 0, resetAt: now + HOUR } : world.used

const limitHeaders = (used: FakeLinear["used"], complexity: number) => ({
  "x-ratelimit-requests-limit": String(REQUESTS_AN_HOUR),
  "x-ratelimit-requests-remaining": String(Math.max(0, REQUESTS_AN_HOUR - used.requests)),
  "x-ratelimit-requests-reset": String(used.resetAt),
  "x-ratelimit-complexity-limit": String(POINTS_AN_HOUR),
  "x-ratelimit-complexity-remaining": String(Math.max(0, POINTS_AN_HOUR - used.points)),
  "x-ratelimit-complexity-reset": String(used.resetAt),
  "x-complexity": String(complexity),
})

/** What the fake answers `request`. */
export const answer = (world: FakeLinear, request: FakeRequest): FakeAnswer => {
  const plain = (
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ): FakeAnswer => ({
    status,
    body,
    headers,
    world,
    asked: null,
    wrote: null,
  })
  if (world.down) return plain(503, { message: "Service Unavailable" })
  const body = record(request.body)
  const query = typeof body.query === "string" ? body.query : ""
  const operation = typeof body.operationName === "string" ? body.operationName : ""
  const variables = record(body.variables)
  if (request.authorization !== FAKE_KEY) {
    return plain(200, errors("AUTHENTICATION_ERROR", "Authentication required, not authenticated"))
  }
  let complexity: number
  try {
    complexity = complexityOf(query, variables)
  } catch {
    return plain(200, errors("GRAPHQL_PARSE_FAILED", "Syntax Error"))
  }
  const used = hourOf(world, request.now)
  if (used.requests >= REQUESTS_AN_HOUR || used.points + complexity > POINTS_AN_HOUR) {
    return plain(400, errors("RATELIMITED", "Rate limit exceeded"), limitHeaders(used, complexity))
  }
  const spent = { ...used, requests: used.requests + 1, points: used.points + complexity }
  const counted = { ...world, used: spent }
  const headers = limitHeaders(spent, complexity)
  const asked = { operation, after: typeof variables.after === "string" ? variables.after : null }
  const reply = (status: number, replied: unknown, after: FakeLinear = counted): FakeAnswer => ({
    status,
    body: replied,
    headers,
    world: after,
    asked,
    wrote: null,
  })
  if (complexity > QUERY_POINTS_AT_MOST) {
    return reply(200, errors("QUERY_TOO_COMPLEX", `Query too complex: ${complexity} points`))
  }
  // A test's copy cut in the middle: this many pages, then down for `CopyIssues`.
  const left = operation === "CopyIssues" ? world.copyPagesLeft : null
  if (left !== null && left <= 0) return reply(503, { message: "Service Unavailable" })
  const kept = left === null ? counted : { ...counted, copyPagesLeft: left - 1 }
  if (/^\s*mutation\b/.test(query)) {
    if (world.readOnly) return reply(200, errors("FORBIDDEN", "Forbidden"))
    if (world.unanswered === "lost") return reply(503, { message: "Service Unavailable" })
    const done = mutationOf(counted, operation, variables, request.now)
    if (done === "unknown") {
      return reply(200, errors("GRAPHQL_VALIDATION_FAILED", "Unknown mutation"))
    }
    if (done === "missing") return reply(200, errors("ENTITY_NOT_FOUND", "Entity not found"))
    const wrote = { operation, variables }
    if (world.unanswered === "kept") {
      return { ...reply(503, { message: "Service Unavailable" }, done.world), wrote }
    }
    return { ...reply(200, { data: done.data }, done.world), wrote }
  }
  try {
    const data = dataOf(world, operation, query, variables)
    if (data === undefined)
      return reply(200, errors("GRAPHQL_VALIDATION_FAILED", "Unknown operation"))
    if (data === null) return reply(200, errors("ENTITY_NOT_FOUND", "Entity not found"))
    return reply(200, { data }, kept)
  } catch (error) {
    if (error instanceof UnknownFilter) {
      return reply(200, errors("GRAPHQL_VALIDATION_FAILED", "Unknown filter"))
    }
    throw error
  }
}
