import { draftOfLabel, isUnderWay, type Session } from "@daive/sdk/contracts"
import { isNewSkillName, isUserInvocable } from "../../shared/rules.ts"
import type { SkillPlace, SkillSummary } from "../../shared/skill.ts"

/** The place "Create with Claude" writes to: mine, or a workspace's. */
export type AuthorPlace =
  | { readonly _tag: "Mine" }
  | { readonly _tag: "Workspace"; readonly workspace: string }

/** The place deduced from the page: the workspace the list is filtered on, else mine. */
export const authorPlaceOf = (workspace: string | null): AuthorPlace =>
  workspace === null ? { _tag: "Mine" } : { _tag: "Workspace", workspace }

/**
 * Whether `/command` can be run where "Create with Claude" writes: its session works in a draft's
 * folder in Daive's data, outside any workspace, so only a skill of mine or of a plugin is there,
 * whatever the place the skill goes to.
 */
export const commandFound = (skills: ReadonlyArray<SkillSummary>, command: string): boolean =>
  skills.some(
    (skill) =>
      skill.command === command &&
      isUserInvocable(skill.invocation) &&
      (skill.place._tag === "Mine" || skill.place._tag === "Plugin"),
  )

/** The drafts one of the author's sessions is in a turn in, by id: the list says so. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (one.origin?.plugin !== "skills" || one.origin.kind !== "author") return []
      const draft = draftOfLabel(one.origin.label)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )

/** What is wrong with a name, as the dialog says it: nothing, a bad name, or one taken here. */
export const nameProblemOf = (
  skills: ReadonlyArray<SkillSummary>,
  place: SkillPlace,
  name: string,
): "bad" | "taken" | null => {
  const trimmed = name.trim()
  if (trimmed === "") return null
  if (!isNewSkillName(trimmed)) return "bad"
  return skills.some(
    (skill) =>
      skill.folder === trimmed &&
      skill.place._tag === place._tag &&
      (place._tag !== "Workspace" ||
        (skill.place._tag === "Workspace" && skill.place.workspace === place.workspace)),
  )
    ? "taken"
    : null
}
