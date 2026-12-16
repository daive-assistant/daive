import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import {
  frontmatterValue,
  scriptedSlashCommands,
} from "../../../../src/server/sessions/adapters/scripted/slashCommands.ts"

describe("the slash commands of the scripted Claude Code", () => {
  it("reads one line of the frontmatter, unquoted", () => {
    const text = '---\nname: x\ndescription: "Reviews a PR."\nargument-hint: [pr]\n---\n# X'
    assert.strictEqual(frontmatterValue(text, "description"), "Reviews a PR.")
    assert.strictEqual(frontmatterValue(text, "argument-hint"), "[pr]")
    assert.isNull(frontmatterValue(text, "model"))
    assert.isNull(frontmatterValue("# no frontmatter\ndescription: x", "description"))
  })

  it.effect("lists the project's skill folders, then the Claude folder's, each name once", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-commands-" })
      const skill = (folder: string, name: string, front: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(path.join(folder, name), { recursive: true })
          yield* fs.writeFileString(path.join(folder, name, "SKILL.md"), `---\n${front}\n---\n`)
        })
      const project = path.join(root, "repo", ".claude", "skills")
      const mine = path.join(root, "home", ".claude", "skills")
      yield* skill(project, "review-pr", "description: Reviews.\nargument-hint: [pr]")
      yield* skill(project, "standup", "description: The project's.")
      yield* skill(mine, "standup", "description: Mine.")
      yield* skill(mine, "notes", "description: Notes.")
      yield* fs.makeDirectory(path.join(mine, "empty"), { recursive: true })

      const commands = yield* scriptedSlashCommands(fs, path, path.join(root, "repo"), {
        HOME: path.join(root, "home"),
      })
      assert.deepStrictEqual(
        commands.map((one) => [one.name, one.description, one.argumentHint, one.builtin]),
        [
          ["compact", "Compacts the conversation.", null, true],
          ["review-pr", "Reviews.", "[pr]", false],
          ["standup", "The project's.", null, false],
          ["notes", "Notes.", null, false],
        ],
      )
      const none = yield* scriptedSlashCommands(fs, path, path.join(root, "nowhere"), null)
      assert.deepStrictEqual(
        none.map((one) => one.name),
        ["compact"],
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.effect("lists the skills of the plugin folders it loads, under the plugin's name", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-commands-" })
      const folder = (name: string, manifest: string | null, skills: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const at = path.join(root, name)
          yield* fs.makeDirectory(path.join(at, ".claude-plugin"), { recursive: true })
          if (manifest !== null) {
            yield* fs.writeFileString(path.join(at, ".claude-plugin", "plugin.json"), manifest)
          }
          for (const skill of skills) {
            yield* fs.makeDirectory(path.join(at, "skills", skill), { recursive: true })
            yield* fs.writeFileString(
              path.join(at, "skills", skill, "SKILL.md"),
              `---\ndescription: ${skill} of ${name}.\n---\n`,
            )
          }
          return at
        })
      const named = yield* folder("one", '{"name":"daive-acme"}', ["filter", "triage"])
      const unnamed = yield* folder("two", "{}", ["notes"])
      const unloaded = yield* folder("three", null, ["hidden"])
      const broken = yield* folder("four", "{not json", ["hidden"])

      const commands = yield* scriptedSlashCommands(fs, path, root, null, [
        named,
        unnamed,
        unloaded,
        broken,
      ])
      assert.deepStrictEqual(
        commands.map((one) => [one.name, one.description]),
        [
          ["compact", "Compacts the conversation."],
          ["daive-acme:filter", "filter of one."],
          ["daive-acme:triage", "triage of one."],
          ["two:notes", "notes of two."],
        ],
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
