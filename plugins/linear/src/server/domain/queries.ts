import { Schema, SchemaGetter } from "effect"
import { STATE_TYPES, type StateType } from "../../shared/model.ts"

/**
 * The queries the plugin sends Linear, by name, and the shapes of their answers. Each stays under
 * `QUERY_BUDGET` points (`test/complexity.test.ts`); a page of whole issues holds 50 of them, since
 * 100 would cost more than Linear allows one query.
 */

/** Whole issues per page. */
export const ISSUES_PAGE = 50

/** Short rows (changes, ids) per page. */
export const ROWS_PAGE = 250

/** Everything the copy keeps of an issue, its description included (about 114 points). */
export const ISSUE_FIELDS = `id identifier title url description priority branchName createdAt updatedAt estimate dueDate completedAt canceledAt archivedAt
  state { id name type } team { id key } assignee { id name displayName isMe }
  labels(first: 20) { nodes { id name } } cycle { id number } project { id name } parent { id identifier }
  attachments(first: 10) { nodes { url title } }
  inverseRelations(first: 20) { nodes { type issue { id identifier state { type } } } }`

const PAGE_INFO = "pageInfo { hasNextPage endCursor }"

/** A request: its operation's name, its text and its variables. */
export interface LinearRequest {
  readonly operation: string
  readonly query: string
  readonly variables?: Readonly<Record<string, unknown>>
}

export const viewerQuery: LinearRequest = {
  operation: "Viewer",
  query: "query Viewer { viewer { id name displayName } organization { id name urlKey } }",
}

export const teamsQuery: LinearRequest = {
  operation: "Teams",
  query: `query Teams { teams(first: 50) { nodes { id key name
    states(first: 50) { nodes { id name type position } } activeCycle { id number }
    gitAutomationStates(first: 20) { nodes { event state { id } } } } } }`,
}

export const labelsQuery = (after: string | null): LinearRequest => ({
  operation: "Labels",
  query: `query Labels($after: String) { issueLabels(first: ${ROWS_PAGE}, after: $after) { nodes { id name team { id } } ${PAGE_INFO} } }`,
  variables: { after },
})

export const organizationQuery: LinearRequest = {
  operation: "Organization",
  query: `query Organization { viewer { teams(first: 50) { nodes { id key } } }
    projects(first: 250) { nodes { id name } }
    customViews(first: 250) { nodes { id name shared team { key } } } }`,
}

export const membersQuery = (team: string): LinearRequest => ({
  operation: "Members",
  query: `query Members($team: String!) { team(id: $team) { members(first: ${ROWS_PAGE}) { nodes { id name displayName isMe } } } }`,
  variables: { team },
})

export const copyIssuesQuery = (filter: unknown, after: string | null): LinearRequest => ({
  operation: "CopyIssues",
  query: `query CopyIssues($filter: IssueFilter, $after: String) { issues(filter: $filter, first: ${ISSUES_PAGE}, after: $after, orderBy: updatedAt) { nodes { ${ISSUE_FIELDS} } ${PAGE_INFO} } }`,
  variables: { filter, after },
})

export const issueChangesQuery = (since: string, after: string | null): LinearRequest => ({
  operation: "IssueChanges",
  query: `query IssueChanges($filter: IssueFilter, $after: String) { issues(filter: $filter, first: ${ROWS_PAGE}, after: $after, includeArchived: true, orderBy: updatedAt) { nodes { id updatedAt archivedAt team { id } assignee { id } state { type } } ${PAGE_INFO} } }`,
  variables: { filter: { updatedAt: { gt: since } }, after },
})

export const issuesByIdQuery = (ids: ReadonlyArray<string>): LinearRequest => ({
  operation: "IssuesById",
  query: `query IssuesById($filter: IssueFilter) { issues(filter: $filter, first: ${ISSUES_PAGE}, includeArchived: true) { nodes { ${ISSUE_FIELDS} } } }`,
  variables: { filter: { id: { in: [...ids] } } },
})

export const issueIdsQuery = (filter: unknown, after: string | null): LinearRequest => ({
  operation: "IssueIds",
  query: `query IssueIds($filter: IssueFilter, $after: String) { issues(filter: $filter, first: ${ROWS_PAGE}, after: $after) { nodes { id updatedAt } ${PAGE_INFO} } }`,
  variables: { filter, after },
})

export const notificationsQuery: LinearRequest = {
  operation: "Notifications",
  query: `query Notifications { notifications(first: 50) { nodes { id type createdAt ... on IssueNotification { issue { id } } } } }`,
}

/**
 * One issue by its key (`ENG-7`): its team's key and its number, whole. An issue outside the copy
 * is read so, when its page is opened; none when Linear has none this key can see.
 */
export const issueByKeyQuery = (team: string, number: number): LinearRequest => ({
  operation: "IssueByKey",
  query: `query IssueByKey($filter: IssueFilter) { issues(filter: $filter, first: 1) { nodes { ${ISSUE_FIELDS} } } }`,
  variables: { filter: { team: { key: { eq: team } }, number: { eq: number } } },
})

/** The most comments the page reads of an issue: the last ones. */
export const COMMENTS_PAGE = 50

/**
 * The comments of an issue, read when its page opens and every minute while it is open, the last
 * 50, and its sub-issues by key (those of a team the copy does not hold included).
 */
export const commentsQuery = (id: string): LinearRequest => ({
  operation: "Comments",
  query: `query Comments($id: String!) { issue(id: $id) { id
    comments(last: ${COMMENTS_PAGE}, orderBy: createdAt) { nodes { id body createdAt url user { name } botActor { name } externalUser { name } } }
    children(first: 50) { nodes { id identifier title state { name type } } } } }`,
  variables: { id },
})

/**
 * The issues a view of Linear holds, by id only: all of them (`filter` null), or among `ids`, those
 * that changed in the copy since the view was last read.
 */
export const viewIssuesQuery = (
  view: string,
  ids: ReadonlyArray<string> | null,
  after: string | null,
): LinearRequest => ({
  operation: "ViewIssues",
  query: `query ViewIssues($view: String!, $filter: IssueFilter, $after: String) { customView(id: $view) { issues(filter: $filter, first: ${ROWS_PAGE}, after: $after) { nodes { id } ${PAGE_INFO} } } }`,
  variables: { view, filter: ids === null ? null : { id: { in: [...ids] } }, after },
})

/** Every query, as the complexity test reads them, with their largest variables. */
export const ALL_QUERIES: ReadonlyArray<LinearRequest> = [
  viewerQuery,
  teamsQuery,
  labelsQuery(null),
  organizationQuery,
  membersQuery("team"),
  copyIssuesQuery({}, null),
  issueChangesQuery("2026-01-01T00:00:00.000Z", null),
  issuesByIdQuery([]),
  issueIdsQuery({}, null),
  notificationsQuery,
  viewIssuesQuery("view", null, null),
  issueByKeyQuery("ENG", 7),
  commentsQuery("issue"),
]

// The answers, as Linear gives them: only what the plugin reads.

const Nodes = <S extends Schema.Top>(item: S) => Schema.Struct({ nodes: Schema.Array(item) })

export const PageInfo = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.NullOr(Schema.String),
})

const Paged = <S extends Schema.Top>(item: S) =>
  Schema.Struct({ nodes: Schema.Array(item), pageInfo: PageInfo })

export const ViewerAnswer = Schema.Struct({
  viewer: Schema.Struct({ id: Schema.String, name: Schema.String, displayName: Schema.String }),
  organization: Schema.Struct({ id: Schema.String, name: Schema.String, urlKey: Schema.String }),
})

/**
 * A state's type. Linear's API says a text, not an enum: a type this plugin does not know reads as
 * `backlog`, open and not started, so that one state never keeps every issue from being read.
 */
const AnyStateType = Schema.String.pipe(
  Schema.decodeTo(Schema.Literals(STATE_TYPES), {
    decode: SchemaGetter.transform(
      (raw: string): StateType => STATE_TYPES.find((one) => one === raw) ?? "backlog",
    ),
    encode: SchemaGetter.transform((type: StateType): string => type),
  }),
)

export const TeamNode = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  name: Schema.String,
  states: Nodes(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      type: AnyStateType,
      position: Schema.Number,
    }),
  ),
  activeCycle: Schema.NullOr(Schema.Struct({ id: Schema.String, number: Schema.Number })),
  gitAutomationStates: Nodes(
    Schema.Struct({
      event: Schema.String,
      state: Schema.NullOr(Schema.Struct({ id: Schema.String })),
    }),
  ),
})
export type TeamNode = typeof TeamNode.Type

export const TeamsAnswer = Schema.Struct({ teams: Nodes(TeamNode) })

export const LabelsAnswer = Schema.Struct({
  issueLabels: Paged(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      team: Schema.NullOr(Schema.Struct({ id: Schema.String })),
    }),
  ),
})

export const OrganizationAnswer = Schema.Struct({
  viewer: Schema.Struct({ teams: Nodes(Schema.Struct({ id: Schema.String, key: Schema.String })) }),
  projects: Nodes(Schema.Struct({ id: Schema.String, name: Schema.String })),
  customViews: Nodes(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      shared: Schema.Boolean,
      team: Schema.NullOr(Schema.Struct({ key: Schema.String })),
    }),
  ),
})

export const UserNode = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  displayName: Schema.String,
  isMe: Schema.Boolean,
})
export type UserNode = typeof UserNode.Type

export const MembersAnswer = Schema.Struct({
  team: Schema.Struct({ members: Nodes(UserNode) }),
})

/** An issue as `ISSUE_FIELDS` reads it. */
export const IssueNode = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  title: Schema.String,
  url: Schema.String,
  description: Schema.NullOr(Schema.String),
  priority: Schema.Number,
  branchName: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  estimate: Schema.NullOr(Schema.Number),
  dueDate: Schema.NullOr(Schema.String),
  completedAt: Schema.NullOr(Schema.String),
  canceledAt: Schema.NullOr(Schema.String),
  archivedAt: Schema.NullOr(Schema.String),
  state: Schema.Struct({ id: Schema.String, name: Schema.String, type: AnyStateType }),
  team: Schema.Struct({ id: Schema.String, key: Schema.String }),
  assignee: Schema.NullOr(UserNode),
  labels: Nodes(Schema.Struct({ id: Schema.String, name: Schema.String })),
  cycle: Schema.NullOr(Schema.Struct({ id: Schema.String, number: Schema.Number })),
  project: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  parent: Schema.NullOr(Schema.Struct({ id: Schema.String, identifier: Schema.String })),
  attachments: Nodes(Schema.Struct({ url: Schema.String, title: Schema.String })),
  inverseRelations: Nodes(
    Schema.Struct({
      type: Schema.String,
      issue: Schema.Struct({
        id: Schema.String,
        identifier: Schema.String,
        state: Schema.Struct({ type: AnyStateType }),
      }),
    }),
  ),
})
export type IssueNode = typeof IssueNode.Type

export const IssuesAnswer = Schema.Struct({ issues: Paged(IssueNode) })

export const IssuesByIdAnswer = Schema.Struct({ issues: Nodes(IssueNode) })

export const ChangeNode = Schema.Struct({
  id: Schema.String,
  updatedAt: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  team: Schema.Struct({ id: Schema.String }),
  assignee: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  state: Schema.Struct({ type: AnyStateType }),
})
export type ChangeNode = typeof ChangeNode.Type

export const ChangesAnswer = Schema.Struct({ issues: Paged(ChangeNode) })

export const IdsAnswer = Schema.Struct({
  issues: Paged(Schema.Struct({ id: Schema.String, updatedAt: Schema.String })),
})

export const ViewIssuesAnswer = Schema.Struct({
  customView: Schema.Struct({ issues: Paged(Schema.Struct({ id: Schema.String })) }),
})

export const NotificationsAnswer = Schema.Struct({
  notifications: Nodes(
    Schema.Struct({
      id: Schema.String,
      type: Schema.String,
      createdAt: Schema.String,
      issue: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
    }),
  ),
})

const Named = Schema.NullOr(Schema.Struct({ name: Schema.String }))

export const CommentNode = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  createdAt: Schema.String,
  url: Schema.String,
  user: Named,
  // An integration may have no name.
  botActor: Schema.NullOr(Schema.Struct({ name: Schema.NullOr(Schema.String) })),
  externalUser: Named,
})
export type CommentNode = typeof CommentNode.Type

export const CommentsAnswer = Schema.Struct({
  issue: Schema.Struct({
    id: Schema.String,
    comments: Nodes(CommentNode),
    children: Nodes(
      Schema.Struct({
        id: Schema.String,
        identifier: Schema.String,
        title: Schema.String,
        state: Schema.Struct({ name: Schema.String, type: AnyStateType }),
      }),
    ),
  }),
})
export type CommentsAnswer = typeof CommentsAnswer.Type
