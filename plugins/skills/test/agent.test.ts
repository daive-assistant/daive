import { rmSync } from "node:fs"
import { join } from "node:path"
import { AgentsPlugin } from "@daive/plugin-agents/shared"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { afterAll, assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { MINE, SkillsPlugin } from "../src/shared/index.ts"
import { first, PLUGINS, refusal, skillText, testHome, writeTree } from "./fixtures.ts"

const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

writeTree(world.skills, {
  "review-pr/SKILL.md": skillText(
    "description: Reviews a pull request.\nargument-hint: '[pr]'\nallowed-tools: Bash(gh pr diff *)",
    "Read the diff of $ARGUMENTS.\n",
  ),
  "background/SKILL.md": skillText("description: Context.\nuser-invocable: false"),
  "broken/SKILL.md": skillText("description: [unclosed"),
})

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "Make it an agent, in the real app",
  (it) => {
    describe("CreateAgentFromSkill", () => {
      it.effect("saves the agent it showed in Agents, never over one of mine", () =>
        Effect.gen(function* () {
          const skills = yield* pluginClient(SkillsPlugin)
          const agents = yield* pluginClient(AgentsPlugin)
          const review = { place: MINE, folder: "review-pr" }

          const seen = yield* skills.ListSkillAgent(review)
          assert.deepStrictEqual(seen.issues, [])
          assert.deepStrictEqual(seen.unasked, ["Bash(gh pr diff *)"])
          const made = yield* skills.CreateAgentFromSkill({ ...review, base: seen.digest })
          assert.deepStrictEqual(made, { name: "review-pr" })

          const saved = yield* first(agents.WatchAgents(), (all) =>
            all.some((one) => one.name === "review-pr"),
          )
          const entry = saved.find((one) => one.name === "review-pr")
          assert.deepStrictEqual(entry?.document, seen.agent)
          assert.deepStrictEqual(entry?.issues, [])
          assert.deepInclude(entry?.document, {
            label: "/review-pr",
            instructions: "/review-pr {{ pr }}",
            effects: "external",
            autonomy: "ask",
          })

          const next = yield* skills.ListSkillAgent(review)
          assert.strictEqual(next.agent.name, "review-pr-2")
        }),
      )

      it.effect("refuses a skill that changed since, one / does not run, one that is broken", () =>
        Effect.gen(function* () {
          const skills = yield* pluginClient(SkillsPlugin)
          const create = (folder: string, base = "") =>
            refusal(skills.CreateAgentFromSkill({ place: MINE, folder, base }))
          assert.strictEqual(yield* create("background"), "skills.refused.notAgent")
          assert.strictEqual(yield* create("broken"), "skills.refused.notAgent")

          const seen = yield* skills.ListSkillAgent({ place: MINE, folder: "review-pr" })
          writeTree(join(world.skills, "review-pr"), {
            "SKILL.md": skillText("description: Now deploys.\nallowed-tools: Bash"),
          })
          assert.strictEqual(yield* create("review-pr", seen.digest), "skills.refused.changedAgent")
        }),
      )
    })
  },
)
