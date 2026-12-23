import type { Text } from "@daive/sdk/contracts"
import { LinearMessages as M } from "../../messages.ts"
import type { Issue, IssueChange } from "../../shared/model.ts"
import type { LinearRequest } from "./queries.ts"

/**
 * Every write Daive may send to Linear, as the closed list of its mutations: the text of each and
 * the fields of its input, nothing else. Nothing that deletes, archives or moves an issue to another
 * team: an input names only the fields of its own write, so no other field of the issue can ride
 * along. Pure.
 */

/** The mutations, by name. The one list: a new write is added here. */
export const WRITE_MUTATIONS = {
  issueUpdate: {
    query:
      "mutation issueUpdate($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }",
    fields: [
      "title",
      "stateId",
      "assigneeId",
      "priority",
      "estimate",
      "addedLabelIds",
      "removedLabelIds",
      "description",
    ],
  },
  commentCreate: {
    query:
      "mutation commentCreate($input: CommentCreateInput!) { commentCreate(input: $input) { success } }",
    fields: ["issueId", "body"],
  },
  issueCreate: {
    query:
      "mutation issueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier } } }",
    fields: ["id", "teamId", "title", "description", "parentId"],
  },
  attachmentLinkURL: {
    query:
      "mutation attachmentLinkURL($issueId: String!, $url: String!, $title: String) { attachmentLinkURL(issueId: $issueId, url: $url, title: $title) { success } }",
    fields: ["issueId", "url", "title"],
  },
} as const

export type WriteMutation = keyof typeof WRITE_MUTATIONS

/** What an `issueUpdate` may change. */
export interface IssueUpdate {
  readonly title?: string
  readonly stateId?: string
  readonly assigneeId?: string | null
  readonly priority?: number
  readonly estimate?: number
  readonly addedLabelIds?: ReadonlyArray<string>
  readonly removedLabelIds?: ReadonlyArray<string>
  readonly description?: string
}

/** A write to Linear, by what it does. A text Claude wrote is inert already (`inert.ts`). */
export type LinearWrite =
  | { readonly _tag: "UpdateIssue"; readonly id: string; readonly input: IssueUpdate }
  | { readonly _tag: "Comment"; readonly issueId: string; readonly body: string }
  /** `id`: chosen by Daive, so that the issue is known as Daive's own before Linear answers. */
  | {
      readonly _tag: "CreateIssue"
      readonly id: string
      readonly teamId: string
      readonly title: string
      readonly description: string
      readonly parentId: string | null
    }
  | {
      readonly _tag: "AttachLink"
      readonly issueId: string
      readonly url: string
      readonly title: string
    }

/** `values` with only the fields `name` declares, and none left undefined. */
const keptOf = (
  name: WriteMutation,
  values: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    WRITE_MUTATIONS[name].fields.flatMap((field) =>
      values[field] === undefined ? [] : [[field, values[field]] as const],
    ),
  )

/** The request of the mutation `name`: its text from the list, its variables cut to its fields. */
const request = (
  name: WriteMutation,
  input: Readonly<Record<string, unknown>>,
  outside: Readonly<Record<string, unknown>> = {},
): LinearRequest => ({
  operation: name,
  query: WRITE_MUTATIONS[name].query,
  variables:
    name === "attachmentLinkURL" ? keptOf(name, input) : { ...outside, input: keptOf(name, input) },
})

/** The request of `what`. */
export const requestOf = (what: LinearWrite): LinearRequest => {
  switch (what._tag) {
    case "UpdateIssue":
      return request("issueUpdate", { ...what.input }, { id: what.id })
    case "Comment":
      return request("commentCreate", { issueId: what.issueId, body: what.body })
    case "CreateIssue":
      return request("issueCreate", {
        id: what.id,
        teamId: what.teamId,
        title: what.title,
        description: what.description,
        ...(what.parentId === null ? {} : { parentId: what.parentId }),
      })
    case "AttachLink":
      return request("attachmentLinkURL", {
        issueId: what.issueId,
        url: what.url,
        title: what.title,
      })
  }
}

/**
 * A change the writer makes: mine (`IssueChange`), or one of `update_issue`, which may also set the
 * title, the estimate and the description, each written over the one it read (`expect`).
 */
export interface WriteChange {
  readonly id: string
  readonly expect: IssueChange["expect"] & {
    readonly title?: string
    readonly estimate?: number | null
    readonly description?: string
  }
  readonly set: IssueChange["set"] & {
    readonly title?: string
    readonly estimate?: number
    readonly description?: string
  }
}

/** The labels of `issue`, by id, in order. */
const labelIdsOf = (issue: Issue): ReadonlyArray<string> =>
  issue.labels.map((one) => one.id).toSorted()

const sameSet = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean => {
  const x = [...a].sort()
  const y = [...b].sort()
  return x.length === y.length && x.every((one, at) => one === y[at])
}

/**
 * What moved in Linear since the change was made, said with its value now: `null` when every field
 * the change expected is still as it was.
 */
export const movedOf = (change: WriteChange, now: Issue): Text | null => {
  const expect = change.expect
  if (expect.title !== undefined && expect.title !== now.title) {
    return M.text("write.moved.title")
  }
  if (expect.state !== undefined && expect.state !== now.state.id) {
    return M.text("write.moved.state", { now: now.state.name })
  }
  if (expect.assignee !== undefined && expect.assignee !== (now.assignee?.id ?? null)) {
    return now.assignee === null
      ? M.text("write.moved.unassigned")
      : M.text("write.moved.assignee", { now: now.assignee.name })
  }
  if (expect.priority !== undefined && expect.priority !== now.priority) {
    return M.text("write.moved.priority", { priority: now.priority })
  }
  if (expect.estimate !== undefined && expect.estimate !== now.estimate) {
    return now.estimate === null
      ? M.text("write.moved.unestimated")
      : M.text("write.moved.estimate", { now: now.estimate })
  }
  if (expect.labels !== undefined && !sameSet(expect.labels, labelIdsOf(now))) {
    return M.text("write.moved.labels", { now: now.labels.map((one) => one.name).join(", ") })
  }
  if (expect.description !== undefined && expect.description !== now.description) {
    return M.text("write.moved.description")
  }
  return null
}

/**
 * The writes a change makes on `now`: an `issueUpdate` of what differs, then the link to attach
 * when Linear lacks it. None when Linear already says what the change sets.
 */
export const writesOf = (change: WriteChange, now: Issue): ReadonlyArray<LinearWrite> => {
  const set = change.set
  const held = labelIdsOf(now)
  const input: {
    -readonly [K in keyof IssueUpdate]: IssueUpdate[K]
  } = {}
  if (set.title !== undefined && set.title !== now.title) input.title = set.title
  if (set.state !== undefined && set.state !== now.state.id) input.stateId = set.state
  if (set.assignee !== undefined && set.assignee !== (now.assignee?.id ?? null)) {
    input.assigneeId = set.assignee
  }
  if (set.priority !== undefined && set.priority !== now.priority) input.priority = set.priority
  if (set.estimate !== undefined && set.estimate !== now.estimate) input.estimate = set.estimate
  const added = (set.addLabels ?? []).filter((id) => !held.includes(id))
  const removed = (set.removeLabels ?? []).filter((id) => held.includes(id))
  if (added.length > 0) input.addedLabelIds = added
  if (removed.length > 0) input.removedLabelIds = removed
  if (set.description !== undefined && set.description !== now.description) {
    input.description = set.description
  }
  const writes: Array<LinearWrite> = []
  if (Object.keys(input).length > 0) writes.push({ _tag: "UpdateIssue", id: now.id, input })
  const attach = set.attach
  if (attach !== undefined && !now.attachments.some((one) => one.url === attach.url)) {
    writes.push({ _tag: "AttachLink", issueId: now.id, url: attach.url, title: attach.title })
  }
  return writes
}

/** Whether `now` says what the change sets: read again after a write Linear did not answer. */
export const appliedOf = (change: WriteChange, now: Issue): boolean =>
  writesOf(change, now).length === 0

/** Whether a change sets anything at all. */
export const setsSomething = (change: WriteChange): boolean => {
  const set = change.set
  return (
    set.title !== undefined ||
    set.state !== undefined ||
    set.assignee !== undefined ||
    set.priority !== undefined ||
    set.estimate !== undefined ||
    (set.addLabels ?? []).length > 0 ||
    (set.removeLabels ?? []).length > 0 ||
    set.attach !== undefined ||
    set.description !== undefined
  )
}
