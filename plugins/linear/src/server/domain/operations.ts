import type { Text, Value } from "@daive/sdk/contracts"
import { LinearMessages as M } from "../../messages.ts"
import {
  type Issue,
  openBlockersOf,
  PRIORITY_NAMES,
  parseKey,
  type SubIssue,
  type TeamValues,
} from "../../shared/index.ts"
import { inertDescriptionOf } from "./inert.ts"
import type { WriteChange } from "./writes.ts"

/**
 * What the operations of the issue kind make of what they are given, and of what they read: the
 * change an `update_issue` asks, the Markdown of `read_issue`, a line of `search_issues`. Pure.
 * Every refusal names the possible values in English, for the model or the code that called.
 */

/** A refusal: my words, and English for a model. */
export interface Refusal {
  readonly message: Text
  readonly reason: string
}

/** A line of the card: what changes, from what to what. */
export interface Fact {
  readonly label: Text
  readonly value: string
}

/** What an `update_issue` sends, and what its card shows. */
export type UpdatePlan =
  | {
      readonly _tag: "Plan"
      readonly change: WriteChange
      readonly facts: ReadonlyArray<Fact>
      /** The description as it leaves, made inert; `null` when it does not change. */
      readonly text: string | null
    }
  | ({ readonly _tag: "Invalid" } & Refusal)

const invalid = (message: Text, reason: string): UpdatePlan => ({
  _tag: "Invalid",
  message,
  reason,
})

const textOf = (value: Value | undefined): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null

const listOf = (value: Value | undefined): ReadonlyArray<string> =>
  Array.isArray(value)
    ? value.flatMap((one) => (typeof one === "string" && one.trim() !== "" ? [one.trim()] : []))
    : []

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The names a refusal lists. */
const named = (names: ReadonlyArray<string>) => names.join(", ")

/** The value a person goes by: their handle, else their name; `nobody` for none. */
const personName = (person: { readonly handle: string; readonly name: string } | null) =>
  person === null ? "nobody" : person.handle === "" ? person.name : person.handle

/** How to unassign an issue. */
export const NOBODY = "nobody"

/**
 * The change `input` asks on `issue`, in the values of its team: each value by its name (a state's,
 * a member's handle or name, `me`, `nobody`, a priority's, a label's), case aside. It expects the
 * issue as Daive read it, every field it changes included: what moved in Linear since is never
 * written over. A new description is written over the one read, made inert where it may act.
 */
export const updateOf = (
  issue: Issue,
  input: Readonly<Record<string, Value>>,
  values: TeamValues,
  me: string | null,
): UpdatePlan => {
  const team = issue.team.key
  const expect: { -readonly [K in keyof WriteChange["expect"]]: WriteChange["expect"][K] } = {}
  const set: { -readonly [K in keyof WriteChange["set"]]: WriteChange["set"][K] } = {}
  const facts: Array<Fact> = []
  let text: string | null = null

  const title = textOf(input.title)
  if (title !== null && title !== issue.title) {
    expect.title = issue.title
    set.title = title
    facts.push({ label: M.text("create.titleField"), value: `${issue.title} → ${title}` })
  }

  const state = textOf(input.state)
  if (state !== null) {
    const found = values.states.find((one) => same(one.name, state) || one.id === state)
    if (found === undefined) {
      return invalid(
        M.text("operation.update.unknownState", { value: state, team }),
        `Linear has no state "${state}" in ${team}. The states are: ${named(values.states.map((one) => one.name))}. Nothing was sent. Do not retry with this value: use one of these.`,
      )
    }
    if (found.id !== issue.state.id) {
      expect.state = issue.state.id
      set.state = found.id
      facts.push({ label: M.text("field.state"), value: `${issue.state.name} → ${found.name}` })
    }
  }

  const assignee = textOf(input.assignee)
  if (assignee !== null) {
    const found = same(assignee, NOBODY)
      ? null
      : (values.members.find(
          (one) =>
            (same(assignee, "me") && me !== null && one.handle === me) ||
            same(one.handle, assignee) ||
            same(one.name, assignee) ||
            one.id === assignee,
        ) ?? "unknown")
    if (found === "unknown") {
      return invalid(
        M.text("operation.update.unknownAssignee", { value: assignee, team }),
        `"${assignee}" is not a member of ${team}. Its members are: ${named(values.members.map((one) => one.handle))}; or "me", or "${NOBODY}" to unassign. Nothing was sent. Do not retry with this value: use one of these.`,
      )
    }
    const now = issue.assignee?.id ?? null
    if ((found?.id ?? null) !== now) {
      expect.assignee = now
      set.assignee = found?.id ?? null
      facts.push({
        label: M.text("field.assignee"),
        value: `${personName(issue.assignee)} → ${personName(found)}`,
      })
    }
  }

  const priority = textOf(input.priority)
  if (priority !== null) {
    const at = PRIORITY_NAMES.findIndex((one) => same(one, priority))
    if (at === -1) {
      return invalid(
        M.text("operation.update.unknownPriority", { value: priority }),
        `"${priority}" is not a priority. The priorities are: ${named(PRIORITY_NAMES)}. Nothing was sent. Do not retry with this value: use one of these.`,
      )
    }
    if (at !== issue.priority) {
      expect.priority = issue.priority
      set.priority = at
      facts.push({
        label: M.text("field.priority"),
        value: `${PRIORITY_NAMES[issue.priority]} → ${PRIORITY_NAMES[at]}`,
      })
    }
  }

  const estimate = input.estimate
  if (typeof estimate === "number") {
    if (!Number.isInteger(estimate) || estimate < 0) {
      return invalid(
        M.text("operation.update.badEstimate"),
        `${estimate} is not an estimate: Linear takes a whole number of points, 0 or more. Nothing was sent. Do not retry with this value.`,
      )
    }
    if (estimate !== issue.estimate) {
      expect.estimate = issue.estimate
      set.estimate = estimate
      facts.push({
        label: M.text("field.estimate"),
        value: `${issue.estimate ?? "none"} → ${estimate}`,
      })
    }
  }

  const labelsOf = (names: ReadonlyArray<string>) => {
    const found: Array<{ readonly id: string; readonly name: string }> = []
    for (const name of names) {
      const label = values.labels.find((one) => same(one.name, name) || one.id === name)
      if (label === undefined) return name
      if (!found.some((one) => one.id === label.id)) found.push(label)
    }
    return found
  }
  const unknownLabel = (name: string) =>
    invalid(
      M.text("operation.update.unknownLabel", { value: name, team }),
      `Linear has no label "${name}" in ${team}. Its labels are: ${named(values.labels.map((one) => one.name))}. Nothing was sent. Do not retry with this value: use one of these.`,
    )
  const added = labelsOf(listOf(input.add_labels))
  if (typeof added === "string") return unknownLabel(added)
  const removed = labelsOf(listOf(input.remove_labels))
  if (typeof removed === "string") return unknownLabel(removed)
  const held = issue.labels.map((one) => one.id)
  const adding = added.filter((one) => !held.includes(one.id))
  const removing = removed.filter(
    (one) => held.includes(one.id) && !added.some((it) => it.id === one.id),
  )
  if (adding.length > 0 || removing.length > 0) {
    expect.labels = held.toSorted()
    if (adding.length > 0) set.addLabels = adding.map((one) => one.id)
    if (removing.length > 0) set.removeLabels = removing.map((one) => one.id)
    facts.push({
      label: M.text("field.labels"),
      value: [
        ...adding.map((one) => `+ ${one.name}`),
        ...removing.map((one) => `− ${one.name}`),
      ].join(", "),
    })
  }

  const description = input.description
  if (typeof description === "string") {
    const update = inertDescriptionOf(issue.description, description)
    switch (update._tag) {
      case "InHtmlBlock":
        return invalid(
          M.text("operation.update.htmlBlock"),
          `The new description adds a line inside an HTML block, where Linear would read a mention as it is: "${update.line}". Nothing was sent. Do not retry it as it is: put the line outside the block.`,
        )
      case "Update":
        expect.description = issue.description
        set.description = update.text
        // The card shows it whole, as it leaves.
        text = update.text
        break
      case "Unchanged":
        break
    }
  }

  if (Object.keys(set).length === 0) {
    return invalid(
      M.text("operation.update.nothing"),
      `${issue.key} already says what was asked, or nothing was asked: give at least one of title, state, assignee, priority, estimate, add_labels, remove_labels, description. Nothing was sent. Do not retry as it is.`,
    )
  }
  return { _tag: "Plan", change: { id: issue.id, expect, set }, facts, text }
}

/** Whose an issue is, in a line: a handle, or nobody. */
const assigneeOf = (issue: Issue) => (issue.assignee === null ? "nobody" : issue.assignee.handle)

/**
 * An issue as Markdown for a model: its properties, its description, what blocks it, its
 * sub-issues and its last comments (`comments`: `null` when they could not be read).
 */
export const issueMarkdownOf = (
  issue: Issue,
  subIssues: ReadonlyArray<SubIssue>,
  comments: string | null,
): string => {
  const properties = [
    `- Team: ${issue.team.key}`,
    `- State: ${issue.state.name} (${issue.state.type})`,
    `- Priority: ${PRIORITY_NAMES[issue.priority]}`,
    `- Assignee: ${assigneeOf(issue)}`,
    `- Labels: ${issue.labels.length === 0 ? "none" : issue.labels.map((one) => one.name).join(", ")}`,
    ...(issue.project === null ? [] : [`- Project: ${issue.project.name}`]),
    ...(issue.cycle === null ? [] : [`- Cycle: ${issue.cycle.number}`]),
    ...(issue.parent === null ? [] : [`- Parent: ${issue.parent.key}`]),
    ...(issue.estimate === null ? [] : [`- Estimate: ${issue.estimate}`]),
    ...(issue.dueDate === null ? [] : [`- Due: ${issue.dueDate}`]),
    `- Branch: ${issue.branchName === "" ? issue.key.toLowerCase() : issue.branchName}`,
    `- Link: ${issue.url}`,
    `- Updated: ${issue.updatedAt}`,
  ]
  const open = openBlockersOf(issue)
  const blockers =
    issue.blockers.length === 0
      ? "None."
      : issue.blockers
          .map((one) => `- ${one.key} (${one.stateType}${open.includes(one.key) ? ", open" : ""})`)
          .join("\n")
  const children =
    subIssues.length === 0
      ? "None."
      : subIssues
          .map(
            (one) =>
              `- ${one.key}${one.title === null ? "" : `: ${one.title}`}${one.state === null ? "" : ` (${one.state.name})`}`,
          )
          .join("\n")
  return [
    `# ${issue.key}: ${issue.title}`,
    properties.join("\n"),
    "## Description",
    issue.description.trim() === "" ? "No description." : issue.description,
    "## Blocked by",
    blockers,
    "## Sub-issues",
    children,
    "## Last comments",
    comments === null
      ? "Not read: Linear could not be reached, or did not give them."
      : comments.trim() === ""
        ? "None."
        : comments,
  ].join("\n\n")
}

/**
 * The sub-issues as a model reads them: the title of one in a team people outside write in
 * (`outsideTeams`) left out, its key alone, so that its text never reaches the model framed as the
 * team's.
 */
export const keysOnlyOutside = (
  subIssues: ReadonlyArray<SubIssue>,
  outsideTeams: ReadonlyArray<string>,
): ReadonlyArray<SubIssue> =>
  subIssues.map((one) =>
    outsideTeams.includes(parseKey(one.key)?.team ?? "") ? { ...one, title: null } : one,
  )

/**
 * An issue as `search_issues` gives it; `outside`, in a team people outside write in: its title
 * left out (`null`), so that its text never reaches the model framed as the team's.
 */
export const searchedOf = (issue: Issue, outside = false): Readonly<Record<string, Value>> => ({
  key: issue.key,
  title: outside ? null : issue.title,
  team: issue.team.key,
  state: issue.state.name,
  state_type: issue.state.type,
  priority: PRIORITY_NAMES[issue.priority] ?? "none",
  assignee: issue.assignee?.handle ?? null,
  labels: issue.labels.map((one) => one.name),
  parent: issue.parent?.key ?? null,
  url: issue.url,
  updated_at: issue.updatedAt,
})
