import { defineCue, defineSandboxPlugin } from "@daive/sdk/sandbox"
import { Effect } from "effect"
import { SkillsMessages } from "../messages.ts"
import { SkillsPlugin } from "../shared/plugin.ts"
import { REVIEW_CHANGES_AGENT, SKILLS_AUTHOR } from "./conversations.ts"
import { ADDED_SKILL, EDITED_STANDUP, seedSkills, writeMySkill } from "./seed.ts"

export * from "./conversations.ts"
export * from "./seed.ts"

/**
 * What the sandbox plays for Skills, all under its own user home: skills of mine (each way to run
 * one, one synced), a Claude Code plugin's, and the workspace `skills-demo` whose skills are one
 * fine, one that needs a tool, one hidden by mine and one whose frontmatter is broken.
 */
export default defineSandboxPlugin(SkillsPlugin, {
  seed: (seed) => (seed.profile === "ready" ? seedSkills(seed) : Effect.void),
  conversations: [SKILLS_AUTHOR, REVIEW_CHANGES_AGENT],
  cues: [
    defineCue({
      name: "skill-edited",
      routes: ["/*"],
      description: SkillsMessages.text("cue.skillEdited"),
      run: () => writeMySkill("standup", EDITED_STANDUP),
    }),
    defineCue({
      name: "skill-added",
      routes: ["/*"],
      description: SkillsMessages.text("cue.skillAdded"),
      run: () => writeMySkill("release-notes", ADDED_SKILL),
    }),
  ],
})
