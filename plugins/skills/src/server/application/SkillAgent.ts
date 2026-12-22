import { AgentStore } from "@daive/plugin-agents/server"
import { agentIssues } from "@daive/plugin-agents/shared"
import { Refused } from "@daive/sdk/contracts"
import { Context, Effect, Layer } from "effect"
import { SkillsMessages } from "../../messages.ts"
import { agentOfSkill, canBeAgent, unaskedOf } from "../../shared/agent.ts"
import type { SkillAgentPreview } from "../../shared/rpcs.ts"
import type { SkillPlace } from "../../shared/skill.ts"
import { SkillFiles } from "./SkillFiles.ts"
import { SkillIndex } from "./SkillIndex.ts"

/**
 * "Make it an agent": the agent that runs a skill, saved in the Agents plugin's store as its editor
 * saves one: under a name no agent has, or refused with its problems.
 */
export class SkillAgent extends Context.Service<
  SkillAgent,
  {
    /** The agent it would save now, and its problems. */
    readonly preview: (
      place: SkillPlace,
      folder: string,
    ) => Effect.Effect<SkillAgentPreview, Refused>
    /** Saves it; `base` is the preview's `digest`: refused when the skill changed since. */
    readonly create: (
      place: SkillPlace,
      folder: string,
      base: string,
    ) => Effect.Effect<{ readonly name: string }, Refused>
  }
>()("@daive/plugin-skills/SkillAgent") {
  static readonly layer = Layer.effect(
    SkillAgent,
    Effect.gen(function* () {
      const files = yield* SkillFiles
      const agents = yield* AgentStore
      const index = yield* SkillIndex

      const preview = Effect.fn("skills.SkillAgent.preview")(function* (
        place: SkillPlace,
        folder: string,
      ) {
        // What it declares comes from the index: read again, to be of the same moment as its text.
        yield* index.refresh
        const { summary, body, digest } = yield* files.read(place, folder)
        if (!canBeAgent(summary)) {
          return yield* new Refused({ message: SkillsMessages.text("refused.notAgent") })
        }
        const taken = new Set((yield* agents.current).map((entry) => entry.name))
        const agent = agentOfSkill({ summary, body }, taken)
        return {
          agent,
          issues: agentIssues(agent),
          unasked: unaskedOf(summary.allowedTools, body),
          digest,
        }
      })

      const create = Effect.fn("skills.SkillAgent.create")(function* (
        place: SkillPlace,
        folder: string,
        base: string,
      ) {
        const { agent, digest } = yield* preview(place, folder)
        if (digest !== base) {
          return yield* new Refused({ message: SkillsMessages.text("refused.changedAgent") })
        }
        const saved = yield* agents.save(agent, null, null)
        return { name: saved.name }
      })

      return SkillAgent.of({ preview, create })
    }),
  )
}
