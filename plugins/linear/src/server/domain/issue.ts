import type { BatchRow, Row } from "@daive/sdk/server"
import { Option, Schema } from "effect"
import { CLOSED_TYPES, Issue, type Person, type Team } from "../../shared/model.ts"
import type { IssueNode, TeamNode, UserNode } from "./queries.ts"

/**
 * An issue as Linear answers it, as the copy keeps it, and its row in the store. Pure.
 */

const priorityOf = (n: number): Issue["priority"] =>
  n === 1 || n === 2 || n === 3 || n === 4 ? n : 0

export const personOf = (user: UserNode): Person => ({
  id: user.id,
  name: user.name,
  handle: user.displayName,
})

/**
 * The issue `node` says. `cycles` gives each team's current cycle, by team id: whether its cycle is
 * the current one is not something an issue says.
 */
export const issueOf = (node: IssueNode, cycles: ReadonlyMap<string, string>): Issue => ({
  id: node.id,
  key: node.identifier,
  title: node.title,
  url: node.url,
  description: node.description ?? "",
  team: { id: node.team.id, key: node.team.key },
  state: { id: node.state.id, name: node.state.name, type: node.state.type },
  priority: priorityOf(node.priority),
  assignee: node.assignee === null ? null : personOf(node.assignee),
  mine: node.assignee?.isMe === true,
  labels: node.labels.nodes.map((label) => ({ id: label.id, name: label.name })),
  cycle:
    node.cycle === null
      ? null
      : {
          id: node.cycle.id,
          number: node.cycle.number,
          current: cycles.get(node.team.id) === node.cycle.id,
        },
  project: node.project === null ? null : { id: node.project.id, name: node.project.name },
  parent: node.parent === null ? null : { id: node.parent.id, key: node.parent.identifier },
  estimate: node.estimate,
  dueDate: node.dueDate,
  branchName: node.branchName,
  attachments: node.attachments.nodes.map((one) => ({ url: one.url, title: one.title })),
  // What blocks it: the relations of type `blocks` whose other end is the blocker.
  blockers: node.inverseRelations.nodes
    .filter((relation) => relation.type === "blocks")
    .map((relation) => ({
      id: relation.issue.id,
      key: relation.issue.identifier,
      stateType: relation.issue.state.type,
    })),
  createdAt: node.createdAt,
  updatedAt: node.updatedAt,
  closedAt: node.completedAt ?? node.canceledAt,
})

/** An issue's row: the fields the store reads, and the whole issue. */
export const issueRowOf = (issue: Issue): BatchRow => ({
  id: issue.id,
  data: {
    key: issue.key,
    team: issue.team.key,
    parent: issue.parent?.id ?? null,
    open: !CLOSED_TYPES.includes(issue.state.type),
    mine: issue.mine,
    updatedAt: issue.updatedAt,
    issue,
  },
})

const decodeIssue = Schema.decodeUnknownOption(Issue)

/** The issue a row holds; `null` for a row that does not decode (the store is rebuilt then). */
export const issueOfRow = (row: Row): Issue | null =>
  Option.getOrNull(decodeIssue((row.data as { readonly issue?: unknown }).issue))

/** A team as the copy keeps it, with its members' ids. */
export const teamOf = (node: TeamNode, members: ReadonlyArray<string>): Team => {
  const states = node.states.nodes
    .toSorted((a, b) => a.position - b.position)
    .map((state) => ({ id: state.id, name: state.name, type: state.type }))
  // Linear moves an issue to this state when a branch or a merge request starts on it.
  const started = node.gitAutomationStates.nodes.find(
    (one) => one.event === "start" && one.state !== null,
  )
  return {
    id: node.id,
    key: node.key,
    name: node.name,
    states,
    activeCycle: node.activeCycle,
    startState: started?.state?.id ?? states.find((state) => state.type === "started")?.id ?? null,
    members: [...members],
  }
}
