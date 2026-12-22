import type { Text } from "@daive/sdk/contracts"
import { SkillsMessages } from "../../messages.ts"
import { isUserInvocable } from "../../shared/rules.ts"
import type { SkillSummary } from "../../shared/skill.ts"

/** A slash command as Claude Code reported it for a session. */
export interface ReportedCommand {
  readonly name: string
  readonly description: string
  readonly argumentHint: string | null
  readonly builtin: boolean
}

/** A row of the `/` list, as the composer takes it (`Completion` of `sdk/web`). */
export interface SkillCompletion {
  readonly key: string
  readonly insert: string
  readonly title: string
  readonly hint: string | null
  readonly description: string | null
  readonly badge: Text | string | null
  readonly sends: boolean
}

/** Where a skill comes from, as its badge says it. */
const badgeOf = (skill: SkillSummary): Text | string =>
  skill.place._tag === "Mine"
    ? skill.synced
      ? "claude.ai"
      : SkillsMessages.text("filter.mine")
    : (skill.placeName ??
      (skill.place._tag === "Workspace" ? skill.place.workspace : skill.place.plugin))

const rowOf = (
  key: string,
  command: string,
  hint: string | null,
  description: string | null,
  badge: Text | string,
): SkillCompletion => ({
  key,
  insert: `/${command} `,
  title: `/${command}`,
  hint,
  description,
  badge,
  sends: hint === null,
})

/** Whether a skill of the index is in `/` for a session of `workspace`, from the index alone. */
const offered = (skill: SkillSummary, workspace: string | null): boolean =>
  isUserInvocable(skill.invocation) &&
  !skill.blocked &&
  skill.shadowedBy === null &&
  (skill.place._tag !== "Workspace" || skill.place.workspace === workspace)

/**
 * The `/` list of a session. With what Claude Code reported for it (`reported`), that
 * list, its own commands and MCP prompts left out, each row joined to the index by command; else
 * the index: mine, the session's workspace's and the Daive plugins', without the hidden ones.
 */
export const completionsOf = (
  skills: ReadonlyArray<SkillSummary>,
  workspace: string | null,
  reported: ReadonlyArray<ReportedCommand> | null,
): ReadonlyArray<SkillCompletion> => {
  if (reported === null) {
    return skills
      .filter((skill) => offered(skill, workspace))
      .map((skill) =>
        rowOf(
          `${skill.place._tag}:${skill.placeName ?? ""}:${skill.folder}`,
          skill.command,
          skill.argumentHint,
          skill.description,
          badgeOf(skill),
        ),
      )
  }
  return reported
    .filter((command) => !command.builtin && !command.name.endsWith(" (MCP)"))
    .flatMap((command) => {
      const known = skills.filter((skill) => skill.command === command.name)
      const skill =
        known.find((one) => offered(one, workspace)) ??
        known.find((one) => one.place._tag !== "Workspace" || one.place.workspace === workspace)
      if (skill !== undefined && !isUserInvocable(skill.invocation)) return []
      return [
        rowOf(
          `reported:${command.name}`,
          command.name,
          skill?.argumentHint ?? command.argumentHint,
          skill?.description ?? (command.description === "" ? null : command.description),
          skill === undefined ? "Claude Code" : badgeOf(skill),
        ),
      ]
    })
}
