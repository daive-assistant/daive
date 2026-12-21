import {
  type Issue,
  issueOf,
  RADAR_LIMITS,
  type RadarPolicy,
  WorkspacesMessages,
} from "@daive/sdk/contracts"

const oneLine = (text: string) =>
  !text.includes("\n") && !text.includes("\r") && !text.includes("\0")

/**
 * What is wrong with a workspace's radar policy, by field (`ignore`, `ignore.3`): more patterns
 * than `RADAR_LIMITS.ignore`, or one that is not a line of at most `RADAR_LIMITS.pattern`
 * characters. Pure: the page's save and the server's both say the same.
 */
export const radarIssues = (policy: RadarPolicy): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  const kept = policy.ignore.filter((pattern) => pattern.trim() !== "")
  if (kept.length > RADAR_LIMITS.ignore) {
    issues.push(
      issueOf(
        WorkspacesMessages.text("radar.ignoreTooMany", { max: RADAR_LIMITS.ignore }),
        "ignore",
      ),
    )
  }
  policy.ignore.forEach((pattern, index) => {
    if (pattern.trim().length > RADAR_LIMITS.pattern || !oneLine(pattern)) {
      issues.push(
        issueOf(
          WorkspacesMessages.text("radar.patternLine", { max: RADAR_LIMITS.pattern }),
          `ignore.${index}`,
        ),
      )
    }
  })
  return issues
}
