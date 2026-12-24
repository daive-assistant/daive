import { join } from "node:path"
import { ME_GRANT } from "@daive/sdk/contracts"
import { SessionSkills } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Cause, Context, Effect, Exit, FileSystem } from "effect"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"
import { envOf } from "./pluginFacade.ts"

vi.setConfig({ testTimeout: 60_000 })

const SKILL_GIVER = join(FIXTURE_PLUGINS, "skill-giver")

/** The skills a new session of `cwd` has, once its process told. */
const skillsIn = (cwd: string, isolated: boolean) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const { id } = yield* sessions.create({
      grant: ME_GRANT,
      cwd,
      title: "Skills",
      ...(isolated ? { isolated: true } : {}),
    })
    yield* sessions.send(id, "Hello")
    const commands = yield* first(sessions.slashCommands(id), (told) => told !== null)
    return (commands ?? []).filter((one) => !one.builtin)
  })

describe("the skills a plugin gives the sessions (SessionSkills)", () => {
  it.live("are in every session but an isolated one, from the plugin's own files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-skills-" })
      assert.deepStrictEqual(yield* skillsIn(cwd, false), [
        {
          name: "skill-giver:ask-first",
          description: "Asks before it touches a service.",
          argumentHint: null,
          builtin: false,
        },
      ])
      assert.deepStrictEqual(yield* skillsIn(cwd, true), [])
    }).pipe(
      Effect.scoped,
      Effect.provide(TestApp({ plugins: [SKILL_GIVER] })),
      Effect.provide(NodeServices.layer),
    ),
  )

  it.live("go with the plugin's scope, and never come from outside its folder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "daive-skills-" }),
      )
      const claudeFolder = (path: string, manifest: string | null) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(join(path, ".claude-plugin"), { recursive: true })
          if (manifest === null) return
          yield* fs.writeFileString(join(path, ".claude-plugin", "plugin.json"), manifest)
        })
      // An installed plugin is reached by a link: the folder is where its files really are.
      const files = join(root, "store", "plugin")
      const installed = join(root, "installed")
      yield* claudeFolder(join(files, "claude"), '{"name":"kit"}')
      yield* claudeFolder(join(files, "bare"), null)
      yield* claudeFolder(join(files, "nameless"), "{}")
      yield* claudeFolder(join(root, "elsewhere"), '{"name":"else"}')
      yield* fs.symlink(files, installed)
      yield* fs.symlink(join(root, "elsewhere"), join(files, "leads-out"))

      const registry = yield* ToolRegistry
      const register = (folder: string) =>
        Effect.flatMap(envOf({ id: "kit" }, installed), (env) =>
          Context.get(env, SessionSkills).register(folder),
        )
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* register("claude")
          assert.deepStrictEqual(yield* registry.claudePlugins, [join(files, "claude")])
        }),
      )
      assert.deepStrictEqual(yield* registry.claudePlugins, [])

      const refusals: ReadonlyArray<readonly [string, string]> = [
        ["../../elsewhere", "outside its own folder"],
        [join(root, "elsewhere"), "outside its own folder"],
        ["leads-out", "outside its own folder"],
        ["bare", ".claude-plugin/plugin.json"],
        ["nameless", ".claude-plugin/plugin.json"],
        ["nowhere", ".claude-plugin/plugin.json"],
      ]
      for (const [folder, why] of refusals) {
        const exit = yield* Effect.exit(Effect.scoped(register(folder)))
        assert.isTrue(Exit.isFailure(exit), folder)
        const said = Exit.isFailure(exit) ? Cause.pretty(exit.cause) : ""
        assert.include(said, `kit gives sessions the skills of "${folder}"`)
        assert.include(said, why)
      }
      assert.deepStrictEqual(yield* registry.claudePlugins, [])
    }).pipe(Effect.scoped, Effect.provide(TestApp()), Effect.provide(NodeServices.layer)),
  )
})
