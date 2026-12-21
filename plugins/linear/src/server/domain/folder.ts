import type {
  Checkout,
  FilterCondition,
  FilterNode,
  RunSummary,
  Workspace,
  WorkspaceChoice,
} from "@daive/sdk/contracts"
import { LinearMessages as M } from "../../messages.ts"
import { type Issue, repositoryOf, sameRepository, shownRepository } from "../../shared/index.ts"

/**
 * Where a `Start` on an issue goes: the folder rules I wrote (one file each in the project's
 * `linear/folders/`), then the folders open here. A rule names a repository (`remotePathOf`: host
 * and path), never a workspace's id. Pure.
 */

/** A rule as its file says it, its filter read. */
export interface FolderRule {
  /** Its file's name, without `.json`. */
  readonly id: string
  /** As written in the file (`team:ENG`). */
  readonly text: string
  readonly filter: FilterNode
  readonly repository: string
}

/** What a rule is about: one project, one team, or anything else. */
export type RuleScope = "project" | "team" | "other"

const RANKS: Readonly<Record<RuleScope, number>> = { project: 0, team: 1, other: 2 }

/** The one condition of a filter, when it is nothing else. */
const onlyCondition = (filter: FilterNode): FilterCondition | null => {
  if (filter._tag === "Condition") return filter
  if (filter.not || filter.items.length !== 1) return null
  const [one] = filter.items
  return one === undefined ? null : onlyCondition(one)
}

/** `project:Exports` is a project's rule, `team:ENG` a team's, anything else neither. */
export const scopeOf = (filter: FilterNode): RuleScope => {
  const condition = onlyCondition(filter)
  if (condition === null || condition.not || condition.op !== "is") return "other"
  return condition.field === "project" ? "project" : condition.field === "team" ? "team" : "other"
}

/** The rules in the order they are tried: projects', then teams', then the others, each by file name. */
export const orderRules = (rules: ReadonlyArray<FolderRule>): ReadonlyArray<FolderRule> =>
  rules.toSorted(
    (a, b) =>
      RANKS[scopeOf(a.filter)] - RANKS[scopeOf(b.filter)] ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )

/** The first rule `issue` passes, in their order; `null` for none. */
export const ruleOf = (
  rules: ReadonlyArray<FolderRule>,
  passes: (filter: FilterNode) => boolean,
): FolderRule | null => orderRules(rules).find((rule) => passes(rule.filter)) ?? null

/** Where it goes, and the rule that said so. */
export interface FolderChoice {
  readonly choice: WorkspaceChoice
  readonly rule: FolderRule | null
}

/**
 * Where `issue` starts, in this order: a true rule whose repository is open here gives that folder
 * if the issue is mine, else a choice that puts it first (`linked`); a true rule whose repository
 * is not open here, nowhere, with why; else the only folder there is; else a choice.
 */
export const folderOf = (
  issue: Pick<Issue, "mine">,
  workspaces: ReadonlyArray<Workspace>,
  rules: ReadonlyArray<FolderRule>,
  passes: (filter: FilterNode) => boolean,
): FolderChoice => {
  const available = workspaces.filter((one) => one.available)
  const rule = ruleOf(rules, passes)
  if (rule !== null) {
    const here = available.filter((one) => {
      const repository = repositoryOf(one.remote)
      return repository !== null && sameRepository(repository, rule.repository)
    })
    const [first] = here
    if (first === undefined) {
      return {
        choice: {
          _tag: "Nowhere",
          reason: M.text("folder.nowhere", { repository: shownRepository(rule.repository) }),
        },
        rule,
      }
    }
    if (issue.mine && here.length === 1)
      return { choice: { _tag: "Found", workspace: first.id }, rule }
    return {
      choice: {
        _tag: "Pick",
        options: available.map((one) => one.id),
        linked: here.map((one) => one.id),
      },
      rule,
    }
  }
  const [only] = available
  if (only !== undefined && available.length === 1) {
    return { choice: { _tag: "Found", workspace: only.id }, rule: null }
  }
  return {
    choice: { _tag: "Pick", options: available.map((one) => one.id), linked: [] },
    rule: null,
  }
}

/**
 * A rule's file name from its filter: `team:ENG` is `team-eng`, `project:"Exports"` is
 * `project-exports`; letters, digits and `-`, 60 at most, `rule` when nothing is left.
 */
export const ruleIdOf = (text: string): string => {
  const slug = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
  return slug === "" ? "rule" : slug
}

/** The branch a run works on, when it has one of its own. */
const branchOfCheckout = (checkout: Checkout): string | null =>
  checkout._tag === "Main" ? null : checkout.branch

/** The branch of the last run, among `runs`, that has one. */
export const lastRunBranch = (runs: ReadonlyArray<RunSummary>): string | null => {
  for (const run of runs.toSorted((a, b) => b.createdAt - a.createdAt)) {
    const branch = branchOfCheckout(run.placement.checkout)
    if (branch !== null) return branch
  }
  return null
}
