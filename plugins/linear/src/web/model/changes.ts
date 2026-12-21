import type {
  ChangeResult,
  Gap,
  Issue,
  IssueChange,
  IssueState,
  StartMove,
} from "../../shared/index.ts"

/**
 * The changes my gestures make (`s`, `i`, `p`, the labels), and the one that undoes them: pure.
 * Each says what I had in front of me (`expect`), so that a change Linear made meanwhile is never
 * overwritten.
 */

/** What a gesture sets on every issue it acts on. */
export type Setting =
  /** A state by its name: each issue gets its own team's state of that name. */
  | { readonly _tag: "State"; readonly name: string }
  | { readonly _tag: "Assignee"; readonly person: string | null }
  | { readonly _tag: "Priority"; readonly priority: number }
  | {
      readonly _tag: "Labels"
      readonly add: ReadonlyArray<string>
      readonly remove: ReadonlyArray<string>
    }

/**
 * The change `setting` makes on `issue`, given its team's states; `null` when it changes nothing
 * (the issue says it already, or its team has no such state).
 */
export const changeOf = (
  issue: Issue,
  setting: Setting,
  statesOf: (team: string) => ReadonlyArray<IssueState>,
): IssueChange | null => {
  switch (setting._tag) {
    case "State": {
      const state = statesOf(issue.team.id).find((one) => one.name === setting.name)
      if (state === undefined || state.id === issue.state.id) return null
      return { id: issue.id, expect: { state: issue.state.id }, set: { state: state.id } }
    }
    case "Assignee": {
      const now = issue.assignee?.id ?? null
      if (now === setting.person) return null
      return { id: issue.id, expect: { assignee: now }, set: { assignee: setting.person } }
    }
    case "Priority":
      if (issue.priority === setting.priority) return null
      return {
        id: issue.id,
        expect: { priority: issue.priority },
        set: { priority: setting.priority },
      }
    case "Labels": {
      const held = issue.labels.map((one) => one.id)
      const add = setting.add.filter((id) => !held.includes(id))
      const remove = setting.remove.filter((id) => held.includes(id))
      if (add.length === 0 && remove.length === 0) return null
      return {
        id: issue.id,
        expect: { labels: held },
        set: {
          ...(add.length === 0 ? {} : { addLabels: add }),
          ...(remove.length === 0 ? {} : { removeLabels: remove }),
        },
      }
    }
  }
}

/** The labels an issue has once `change` is done, from what it expected. */
const labelsAfter = (change: IssueChange): ReadonlyArray<string> => [
  ...(change.expect.labels ?? []).filter((id) => !(change.set.removeLabels ?? []).includes(id)),
  ...(change.set.addLabels ?? []),
]

/**
 * The change that undoes `change` once done: it expects what `change` set, and sets back what
 * `change` expected. Through the same gate: if Linear moved meanwhile, nothing is undone.
 */
export const inverseOf = (change: IssueChange): IssueChange => {
  const { expect, set } = change
  return {
    id: change.id,
    expect: {
      ...(set.state === undefined ? {} : { state: set.state }),
      ...(set.assignee === undefined ? {} : { assignee: set.assignee }),
      ...(set.priority === undefined ? {} : { priority: set.priority }),
      ...(expect.labels === undefined ? {} : { labels: labelsAfter(change) }),
    },
    set: {
      ...(set.state === undefined || expect.state === undefined ? {} : { state: expect.state }),
      ...(set.assignee === undefined || expect.assignee === undefined
        ? {}
        : { assignee: expect.assignee }),
      ...(set.priority === undefined || expect.priority === undefined
        ? {}
        : { priority: expect.priority }),
      ...(set.addLabels === undefined ? {} : { removeLabels: set.addLabels }),
      ...(set.removeLabels === undefined ? {} : { addLabels: set.removeLabels }),
    },
  }
}

/** The changes of `results` that are done, as they were sent. */
export const doneChanges = (
  changes: ReadonlyArray<IssueChange>,
  results: ReadonlyArray<ChangeResult>,
): ReadonlyArray<IssueChange> => changes.filter((_change, at) => results[at]?.outcome === "done")

/** The change a start makes: its state, as I had it, to the start state; me when nobody has it. */
export const startChangeOf = (issue: Issue, move: StartMove, me: string | null): IssueChange => {
  const assign = move.assignMe && me !== null
  return {
    id: issue.id,
    expect: { state: issue.state.id, ...(assign ? { assignee: null } : {}) },
    set: { state: move.to.id, ...(assign ? { assignee: me } : {}) },
  }
}

/**
 * The change that closes the gap of `issue` (`Update Linear`): a start moves it to its start
 * state (and me when nobody has it), as I had it; a link attaches the address.
 */
export const gapChangeOf = (issue: Issue, gap: Gap, me: string | null): IssueChange | null => {
  if (gap.kind === "start") {
    return gap.to === null ? null : startChangeOf(issue, { to: gap.to, assignMe: gap.assignMe }, me)
  }
  return gap.attach === null ? null : { id: issue.id, expect: {}, set: { attach: gap.attach } }
}
