import { join } from "node:path"
import { coreClient, pluginClient, textKeyOf, until } from "@daive/sandbox/testing"
import { copyIssues } from "@daive/sdk/i18n"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, expect, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { ToolsMessages } from "../src/messages.ts"
import { LIST_TARGETS, SUMMARIZE } from "../src/sandbox/index.ts"
import { type ToolDocument, ToolsPlugin } from "../src/shared/index.ts"
import {
  answered,
  callTool,
  givenTo,
  onSandbox,
  openSession,
  toolsWhen,
  toolWhen,
} from "./fixtures/app.ts"

vi.setConfig({ testTimeout: 120_000 })

const DOCUMENT: ToolDocument = {
  version: 1,
  script: "list-targets",
  label: "Kinds",
  description: "List the kinds of targets.",
  writes: false,
  everywhere: true,
}

const seeded = toolsWhen(
  (state) => state.tools.length === 3 && state.tools.every((one) => one.script?.approved === true),
)

/** What a session opened now is given of my tools. */
const givenNow = Effect.gen(function* () {
  const id = yield* openSession
  yield* callTool(id, "no_such_tool")
  yield* answered(id).pipe(Effect.ignoreCause)
  return [...(yield* givenTo(id)).keys()].filter((name) => name.startsWith("mcp_tools_")).toSorted()
})

describe("mcp-tools", () => {
  it("follows the copy rules in its catalog", () => {
    expect(copyIssues(ToolsMessages)).toEqual([])
  })

  it.live("loads after Scripts, and an empty project has no tool", () =>
    onSandbox(
      Effect.gen(function* () {
        const core = yield* coreClient
        const plugins = yield* until(core.WatchPlugins(), (all) =>
          all.every((one) => one.state === "active"),
        )
        assert.isTrue(plugins.some((one) => one.manifest.id === "mcp-tools"))
        assert.deepStrictEqual((yield* toolsWhen(() => true)).tools, [])
      }),
      "empty",
    ),
  )

  it.live("promotes a script: its file is written, the sessions have it, and it is accepted", () =>
    onSandbox(
      Effect.gen(function* () {
        const { folder } = yield* seeded
        const tools = yield* pluginClient(ToolsPlugin)
        const saved = yield* tools.SaveTool({
          previous: null,
          name: "kinds",
          document: DOCUMENT,
          base: null,
        })
        assert.strictEqual(saved.standing, "accepted")
        const fs = yield* FileSystem.FileSystem
        assert.deepStrictEqual(
          JSON.parse(yield* fs.readFileString(join(folder, "kinds.json"))),
          DOCUMENT,
        )
        const state = yield* toolsWhen((one) => one.tools.length === 4)
        assert.deepStrictEqual(
          state.scripts.find((one) => one.script.name === "list-targets")?.promotedAs,
          ["kinds", LIST_TARGETS],
        )
        assert.include(yield* givenNow, "mcp_tools_kinds")

        // Renamed: the old file goes; deleted: the script stays.
        const renamed = yield* tools.SaveTool({
          previous: "kinds",
          name: "target_kinds",
          document: DOCUMENT,
          base: saved.digest,
        })
        assert.isFalse(yield* fs.exists(join(folder, "kinds.json")))
        yield* tools.DeleteTool({ name: "target_kinds", base: renamed.digest })
        const after = yield* toolsWhen((one) => one.tools.length === 3)
        assert.isTrue(after.scripts.some((one) => one.script.name === "list-targets"))
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("refuses a name taken, a problem, and a save over a file that changed", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const tools = yield* pluginClient(ToolsPlugin)
        const why = (input: Partial<Parameters<typeof tools.SaveTool>[0]>) =>
          tools
            .SaveTool({ previous: null, name: "kinds", document: DOCUMENT, base: null, ...input })
            .pipe(Effect.flip, Effect.map(textKeyOf))
        assert.strictEqual(yield* why({ name: LIST_TARGETS }), "mcp-tools.refused.exists")
        assert.strictEqual(yield* why({ name: "Kinds!" }), "mcp-tools.refused.issues")
        assert.strictEqual(
          yield* why({ document: { ...DOCUMENT, script: "gone" } }),
          "mcp-tools.refused.issues",
        )
        assert.strictEqual(
          yield* why({ previous: LIST_TARGETS, name: LIST_TARGETS, base: "old" }),
          "mcp-tools.refused.changed",
        )
        assert.strictEqual(
          yield* tools
            .DeleteTool({ name: "none", base: "" })
            .pipe(Effect.flip, Effect.map(textKeyOf)),
          "mcp-tools.refused.unknown",
        )
      }),
    ),
  )

  it.live("gives no session a tool that came or changed on disk, until I accept it", () =>
    onSandbox(
      Effect.gen(function* () {
        const { folder } = yield* seeded
        const tools = yield* pluginClient(ToolsPlugin)
        const fs = yield* FileSystem.FileSystem
        assert.notInclude(yield* givenNow, `mcp_tools_${SUMMARIZE}`)

        // As `git pull` would: the words Claude reads are another's.
        const file = join(folder, `${LIST_TARGETS}.json`)
        const before = JSON.parse(yield* fs.readFileString(file))
        yield* fs.writeFileString(file, JSON.stringify({ ...before, description: "Other words." }))
        const changed = yield* toolWhen(LIST_TARGETS, (one) => one.standing === "changed")
        assert.notInclude(yield* givenNow, `mcp_tools_${LIST_TARGETS}`)

        // My yes is to what I read, not to what it became since.
        const stale = yield* tools
          .AcceptTool({ name: LIST_TARGETS, sight: "another" })
          .pipe(Effect.flip)
        assert.strictEqual(textKeyOf(stale), "mcp-tools.refused.changed")
        yield* tools.AcceptTool({ name: LIST_TARGETS, sight: changed.sight })
        yield* toolWhen(LIST_TARGETS, (one) => one.standing === "accepted")
        assert.include(yield* givenNow, `mcp_tools_${LIST_TARGETS}`)

        // Its group is mine to sort by: another one is the same tool.
        yield* fs.writeFileString(
          file,
          JSON.stringify({ ...before, description: "Other words.", group: "Elsewhere" }),
        )
        const sorted = yield* toolWhen(LIST_TARGETS, (one) => one.document?.group === "Elsewhere")
        assert.strictEqual(sorted.standing, "accepted")
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("lists a file that does not read with why, and never writes over it", () =>
    onSandbox(
      Effect.gen(function* () {
        const { folder } = yield* seeded
        const tools = yield* pluginClient(ToolsPlugin)
        const fs = yield* FileSystem.FileSystem
        const file = join(folder, "broken.json")
        yield* fs.writeFileString(file, "{ not json")
        const broken = yield* toolWhen("broken")
        assert.isNull(broken.document)
        assert.isAbove(broken.issues.length, 0)
        const refused = yield* tools
          .SaveTool({ previous: null, name: "broken", document: DOCUMENT, base: null })
          .pipe(Effect.flip)
        assert.strictEqual(textKeyOf(refused), "mcp-tools.refused.exists")
        assert.isTrue(
          (yield* Effect.exit(
            tools.SaveTool({
              previous: "broken",
              name: "broken",
              document: DOCUMENT,
              base: broken.digest,
            }),
          ))._tag === "Failure",
        )
        assert.strictEqual(yield* fs.readFileString(file), "{ not json")
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )
})
