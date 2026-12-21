import { assert, describe, it } from "@effect/vitest"
import { coreFolders } from "./core-names.rules.ts"
import { idleRules } from "./idle.ts"
import { foldersIn, readRepoFile, type Source, sourcesOf } from "./scan.ts"
import {
  AGENT_SYNTAX,
  AGENTS_DOORS,
  type AllowedAgentName,
  agentNamesOf,
  agentNameViolations,
  agentsDoorsIn,
  agentsOfReadsSubagents,
} from "./subagents.rules.ts"

/** The `src` folders of every plugin: the repository's and those of the examples' projects. */
const pluginSourceFolders = (): ReadonlyArray<string> => [
  ...foldersIn("plugins").map((name) => `plugins/${name}/src`),
  ...foldersIn("examples").flatMap((example) =>
    foldersIn(`examples/${example}/plugins`).map(
      (name) => `examples/${example}/plugins/${name}/src`,
    ),
  ),
]

/**
 * The words that are also an agent's name, where the core writes them for what they say: never an
 * agent of mine.
 */
const ALLOWED: ReadonlyArray<AllowedAgentName> = []

describe("my actions as subagents: the core knows none by name", () => {
  const names = agentNamesOf(sourcesOf(...pluginSourceFolders()))
  // The core's code, not its tests, its fixtures, nor its sandbox and test harness, where an agent
  // of an example is data.
  const sources = sourcesOf(...coreFolders()).filter(
    (source) =>
      !/(\.test\.tsx?|\/testFixtures\.ts)$/.test(source.path) &&
      !/\/(sandbox|testing)\//.test(source.path) &&
      !source.path.startsWith("packages/sandbox/"),
  )

  it("has agents to look for and sources to read", () => {
    assert.deepStrictEqual(
      idleRules([
        { rule: "the agents the plugins and the examples write", count: names.length },
        { rule: "the core's sources", count: sources.length },
      ]),
      [],
    )
    assert.include(names, "rebase")
  })

  it("names no agent of a plugin or an example in packages/", () => {
    assert.deepStrictEqual(
      agentNameViolations(sources, names, ALLOWED).map(
        (v) => `${v.path}:${v.line}: "${v.literal}" names the agent ${v.agent}`,
      ),
      [],
    )
  })

  it("keeps no exception that no longer applies", () => {
    for (const entry of ALLOWED) {
      assert.isAbove(entry.reason.trim().length, 10, `${entry.path}: say why "${entry.literal}"`)
      const holding = agentNameViolations(
        sources.filter((source) => source.path === entry.path),
        names,
        [],
      ).some((v) => v.literal === entry.literal)
      assert.isTrue(holding, `${entry.path} no longer holds "${entry.literal}": remove it`)
    }
  })
})

describe("my actions as subagents: one door to Claude Code", () => {
  const sources = sourcesOf(...coreFolders()).filter((source) => !/\.test\.tsx?$/.test(source.path))

  it("only the adapters build the option agents or read it back", () => {
    const found = sources
      .filter((source) => !AGENTS_DOORS.includes(source.path))
      .flatMap((source) => agentsDoorsIn(source.text).map((line) => `${source.path}:${line}`))
    assert.deepStrictEqual(found, [])
    for (const door of AGENTS_DOORS) {
      assert.isTrue(
        sources.some((source) => source.path === door),
        `${door} is gone: name the door again`,
      )
    }
  })

  it("agentsOf builds it once, from request.subagents", () => {
    assert.isTrue(
      agentsOfReadsSubagents(readRepoFile(AGENTS_DOORS[0] ?? "")),
      "agentsOf no longer builds agents from request.subagents",
    )
  })
})

describe("the rules on the subagents", () => {
  const source = (text: string): Source => ({ path: "packages/core/src/server/a.ts", text })
  const found = (text: string) =>
    agentNameViolations([source(text)], ["rebase", "fix-the-pipeline"], []).map((v) => v.literal)

  it("catch an agent's name, its action and its mention", () => {
    assert.deepStrictEqual(
      found(
        [
          `const a = "fix-the-pipeline"`,
          `const b = "agent:rebase"`,
          `const c = "Run @agent-rebase now."`,
        ].join("\n"),
      ),
      ["fix-the-pipeline", "agent:rebase", "Run @agent-rebase now."],
    )
  })

  it("let the syntax of Claude Code, a plain word, a longer word and a comment go by", () => {
    assert.deepStrictEqual(
      found(
        [
          `const a = "${AGENT_SYNTAX}"`,
          `const b = "@agent-rebased"`,
          `const c = "rebase"`,
          `const d = "fix-the-pipelines"`,
          `// "agent:rebase"`,
        ].join("\n"),
      ),
      [],
    )
  })

  it("read the names an agent's document, a template and a subscription write", () => {
    assert.deepStrictEqual(
      agentNamesOf([
        {
          path: "plugins/agents/src/sandbox/index.ts",
          text: `const A = { version: DOCUMENT_VERSION,\n  name: "fix-it", subscriptions: [{ on: "x", say: "", offer: "tidy" }] }`,
        },
        { path: "plugins/agents/src/shared/templates.ts", text: `const T = { id: "review" }` },
        { path: "plugins/agents/src/shared/other.ts", text: `const U = { id: "not-an-agent" }` },
      ]),
      ["fix-it", "review", "tidy"],
    )
  })

  it("catch the option agents and supportedAgents, not a declaration", () => {
    assert.deepStrictEqual(
      agentsDoorsIn(
        [
          "const options = { agents: Object.fromEntries([]) }",
          "const known = claude.supportedAgents()",
          "  readonly agents: Effect.Effect<ReadonlyArray<KnownAgent>>",
          "const shadowedOf = (keys: Set<string>, agents: ReadonlyArray<{ name: string }>) => keys",
          '// agents: { "rebase": {} }',
        ].join("\n"),
      ),
      ["1: agents:", "2: supportedAgents"],
    )
  })
})
