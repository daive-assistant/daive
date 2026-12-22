import { foldText } from "@daive/sdk/ui"
import type { SkillSummary } from "../../shared/skill.ts"

/**
 * How well `skill` answers `query` in the palette: its command weighs 1, its
 * description 0.3; 0 when neither holds the query. A command that starts with it ranks first.
 */
export const paletteScore = (skill: SkillSummary, query: string): number => {
  const needle = foldText(query.trim())
  if (needle === "") return 1
  const command = foldText(skill.command)
  const commandScore = command.startsWith(needle) ? 1.5 : command.includes(needle) ? 1 : 0
  const descriptionScore = foldText(skill.description ?? "").includes(needle) ? 0.3 : 0
  return commandScore + descriptionScore
}

/** The skills that answer `query`, the best first, then by command. */
export const paletteMatches = (
  skills: ReadonlyArray<SkillSummary>,
  query: string,
): ReadonlyArray<SkillSummary> =>
  skills
    .map((skill) => ({ skill, score: paletteScore(skill, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.skill.command.localeCompare(b.skill.command))
    .map(({ skill }) => skill)

/** The words that find the palette's entries for making a skill. */
const CREATING_WORDS: ReadonlyArray<string> = ["skill", "new", "create", "make", "claude", "write"]

/** Whether `query` asks for making a skill: one of its words starts one of those words. */
export const asksToCreate = (query: string): boolean => {
  const words = foldText(query)
    .split(/\s+/)
    .filter((word) => word !== "")
  return (
    words.length > 0 &&
    words.every((word) => CREATING_WORDS.some((known) => known.startsWith(word)))
  )
}
