import {
  branchFor,
  type Issue,
  issueOf,
  WorkspacesMessages,
  type WorktreePolicy,
} from "@daive/sdk/contracts"

/**
 * Whether `branch` is a name git takes for a branch (`git check-ref-format --branch`, the rules
 * that matter): no space, no control character, none of `~ ^ : ? * [ \`, no `..`, `@{` or `//`,
 * not starting with `-` or `/`, not ending with `/`, `.` or `.lock`, no part starting with `.`.
 */
export const isBranchName = (branch: string): boolean =>
  branch !== "" &&
  branch !== "@" &&
  branch.length <= 200 &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is refused
  !/[\u0000- \u007f~^:?*[\\]/.test(branch) &&
  !branch.includes("..") &&
  !branch.includes("@{") &&
  !branch.includes("//") &&
  !branch.startsWith("-") &&
  !branch.startsWith("/") &&
  !branch.endsWith("/") &&
  !branch.endsWith(".") &&
  !branch.endsWith(".lock") &&
  !branch.split("/").some((part) => part.startsWith("."))

/** A name the template is tried with, to tell a template that makes no valid branch. */
const SAMPLE_NAME = "AMP-12"

/** The template names the worktree: one of its placeholders. */
const NAME_PLACEHOLDER = /\{name(\|lower|\|slug)?\}/

/** What is wrong with a worktree policy, by field (`root`, `branch`). */
export const policyIssues = (policy: WorktreePolicy): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (policy.root.trim() === "") issues.push(issueOf(WorkspacesMessages.text("rootEmpty"), "root"))
  if (!NAME_PLACEHOLDER.test(policy.branch)) {
    issues.push(issueOf(WorkspacesMessages.text("templateWithoutName"), "branch"))
  } else {
    const sample = branchFor(policy, SAMPLE_NAME)
    if (!isBranchName(sample)) {
      issues.push(issueOf(WorkspacesMessages.text("branchInvalid", { branch: sample }), "branch"))
    }
  }
  return issues
}

/** `path` without its trailing slashes (`/` stays `/`). */
const trimmed = (path: string) => (path.length > 1 ? path.replace(/\/+$/, "") : path)

/** Whether `path` is `root` itself or below it, both absolute and resolved. */
export const isWithin = (root: string, path: string): boolean => {
  const base = trimmed(root)
  const target = trimmed(path)
  return target === base || target.startsWith(base === "/" ? "/" : `${base}/`)
}

/** Whether `path` is strictly below `root`: a worktree is never its root folder itself. */
export const isBelow = (root: string, path: string): boolean =>
  isWithin(root, path) && trimmed(root) !== trimmed(path)
