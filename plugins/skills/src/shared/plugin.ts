import { definePlugin, setting } from "@daive/sdk/plugin"
import { SkillsMessages } from "../messages.ts"
import { AUTHOR_PROMPT_DEFAULT, AUTHOR_PROMPT_PATTERN } from "./author.ts"
import { SkillsRpcs } from "./rpcs.ts"

/**
 * The Skills plugin, declared once, which every side takes by reference: its RPCs, and how
 * "Create with Claude" starts.
 */
export const SkillsPlugin = definePlugin("skills", {
  rpcs: SkillsRpcs,
  settings: {
    authorPrompt: setting.text({
      label: SkillsMessages.text("settings.authorPrompt"),
      help: SkillsMessages.text("settings.authorPrompt.help"),
      default: AUTHOR_PROMPT_DEFAULT,
      required: true,
      pattern: AUTHOR_PROMPT_PATTERN,
    }),
    authorMode: setting.select({
      permission: true,
      label: SkillsMessages.text("settings.authorMode"),
      help: SkillsMessages.text("settings.authorMode.help"),
      options: [
        { value: "default", label: SkillsMessages.text("mode.default") },
        { value: "acceptEdits", label: SkillsMessages.text("mode.acceptEdits") },
        { value: "auto", label: SkillsMessages.text("mode.auto") },
      ],
      default: "default",
    }),
  },
})
