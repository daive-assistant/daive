import { defineServerPlugin, SessionSkills } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SkillGiver } from "../shared/plugin.ts"

/** Gives the sessions its skill, from the folder beside its sources. */
export default defineServerPlugin(SkillGiver, {
  layer: Layer.effectDiscard(Effect.flatMap(SessionSkills, (skills) => skills.register("claude"))),
})
