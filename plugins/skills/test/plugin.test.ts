import { rmSync } from "node:fs"
import { join } from "node:path"
import { coreClient, pluginClient, TestApp, textKeyOf } from "@daive/sandbox/testing"
import { afterAll, assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { SkillsPlugin } from "../src/shared/index.ts"
import { first, link, PLUGINS, refusal, skillText, testHome, writeTree } from "./fixtures.ts"

const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

const api = join(world.userHome, "api")
writeTree(world.skills, {
  "standup/SKILL.md": skillText(
    "name: standup\ndescription: My standup.\ndisable-model-invocation: true\narguments: [day]",
  ),
  "explain-code/SKILL.md": skillText("description: Explains code."),
  "synced/notes/SKILL.md": skillText("description: Notes from claude.ai."),
  ".trash/old/SKILL.md": skillText("description: Gone."),
  "not-a-skill/README.md": "nothing\n",
})
writeTree(api, {
  ".claude/skills/review-pr/SKILL.md": skillText(
    "description: Reviews a PR.\narguments: [pr]\ncontext: fork\nagent: Explore",
    "Review $pr.\n",
  ),
  ".claude/skills/explain-code/SKILL.md": skillText("description: The repository's own."),
  ".claude/skills/broken/SKILL.md": skillText("description: [unclosed"),
})
writeTree(world.outside, {
  "far/SKILL.md": skillText("description: Lives elsewhere."),
  "secret.md": skillText("description: Not theirs to show."),
  "tools/1.0/.claude-plugin/plugin.json": JSON.stringify({ name: "tools" }),
  "tools/1.0/skills/lint/SKILL.md": skillText("description: Lints."),
  "off/1.0/skills/unused/SKILL.md": skillText("description: Turned off."),
})
writeTree(world.claude, {
  "settings.json": JSON.stringify({ enabledPlugins: { "off@market": false } }),
  "plugins/installed_plugins.json": JSON.stringify({
    version: 2,
    plugins: {
      "tools@market": [{ scope: "user", installPath: join(world.outside, "tools", "1.0") }],
      "off@market": [{ scope: "user", installPath: join(world.outside, "off", "1.0") }],
    },
  }),
})
link(join(world.outside, "secret.md"), join(api, ".claude", "skills", "leak", "SKILL.md"))
link(join(world.outside, "far"), join(world.skills, "far"))
link(join(world.outside, "nowhere"), join(world.skills, "dangling"))
link(join(world.skills, "standup"), join(api, ".claude", "skills", "linked-standup"))

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the Skills plugin in the real app",
  (it) => {
    describe("the index", () => {
      it.effect("lists mine, the synced ones and a workspace's, with shadowing and problems", () =>
        Effect.gen(function* () {
          const core = yield* coreClient
          yield* core.AddWorkspace({ path: api, name: "api" })
          const skills = yield* pluginClient(SkillsPlugin)
          const state = yield* first(skills.WatchSkills(), (one) =>
            one.skills.some((skill) => skill.command === "review-pr"),
          )
          const by = (command: string, tag: string) =>
            state.skills.find((one) => one.command === command && one.place._tag === tag)
          assert.deepStrictEqual(state.claudeFolder, "~/.claude")
          assert.strictEqual(by("standup", "Mine")?.invocation, "manual")
          assert.deepStrictEqual(by("standup", "Mine")?.arguments, ["day"])
          assert.isTrue(by("standup", "Mine")?.writable)
          const notes = by("notes", "Mine")
          assert.isTrue(notes?.synced)
          assert.isFalse(notes?.writable)
          assert.strictEqual(notes?.folder, "synced/notes")
          assert.isUndefined(state.skills.find((one) => one.command === "old"))
          assert.isUndefined(state.skills.find((one) => one.command === "not-a-skill"))
          assert.isUndefined(state.skills.find((one) => one.command === "synced"))
          assert.strictEqual(by("explain-code", "Workspace")?.shadowedBy, "explain-code")
          assert.isNull(by("explain-code", "Mine")?.shadowedBy)
          assert.strictEqual(by("review-pr", "Workspace")?.placeName, "api")
          const broken = by("broken", "Workspace")
          assert.isTrue(broken?.blocked)
          assert.include(broken?.issues.map((one) => one.code) ?? [], "skills.issue.invalidYaml")
          // A link elsewhere: shown, read-only.
          const far = by("far", "Mine")
          assert.strictEqual(far?.description, "Lives elsewhere.")
          assert.isFalse(far?.writable)
          assert.strictEqual(textKeyOf(far?.readOnly), "skills.readOnly.linkOutside")
          // A link inside my folders: writable.
          assert.isTrue(state.skills.find((one) => one.folder === "linked-standup")?.writable)
          // A Claude Code plugin's: under its name, read-only; one turned off is not there.
          const lint = state.skills.find((one) => one.command === "tools:lint")
          assert.deepStrictEqual(lint?.place, { _tag: "Plugin", plugin: "tools@market" })
          assert.strictEqual(textKeyOf(lint?.readOnly), "skills.readOnly.plugin")
          assert.isUndefined(state.skills.find((one) => one.folder === "unused"))
          // A repository's SKILL.md that is a link out of it: not read, and said.
          const leak = by("leak", "Workspace")
          assert.isNull(leak?.description)
          assert.isTrue(leak?.blocked)
          assert.deepStrictEqual(
            leak?.issues.map((one) => one.code),
            ["skills.issue.fileLinkOutside"],
          )
          assert.strictEqual(
            yield* refusal(
              skills.ListSkill({ place: leak?.place ?? { _tag: "Mine" }, folder: "leak" }),
            ),
            "skills.issue.fileLinkOutside",
          )
          const dangling = by("dangling", "Mine")
          assert.include(dangling?.issues.map((one) => one.code) ?? [], "skills.issue.brokenLink")
        }),
      )

      it.effect("follows a skill written on disk without a refresh", () =>
        Effect.gen(function* () {
          const skills = yield* pluginClient(SkillsPlugin)
          writeTree(world.skills, { "later/SKILL.md": skillText("description: Added later.") })
          const state = yield* first(skills.WatchSkills(), (one) =>
            one.skills.some((skill) => skill.command === "later"),
          )
          assert.isDefined(state.skills.find((one) => one.command === "later"))
        }),
      )
    })
  },
)
