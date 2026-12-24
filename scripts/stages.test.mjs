import { describe, expect, it } from "vitest"
import { changedSince, everything, jobsOf, repository, stagesNamed, stagesOf } from "./stages.mjs"

const plugin = (name, ...needs) => ({ name, needs: [name, ...needs] })
const test = (path, others, examples = []) => ({
  path,
  plugin: path.split("/")[1],
  others,
  examples,
})

/** `pages` needs `scripts`; `agents` starts `gitlab` in a test, which it does not declare. */
const REPO = {
  plugins: [
    plugin("agents"),
    plugin("gitlab"),
    plugin("pages", "scripts"),
    plugin("scripts"),
    plugin("vscode"),
  ],
  examples: [
    { name: "hello", plugins: [] },
    { name: "team", plugins: ["agents", "gitlab", "pages", "scripts"] },
    { name: "vscode", plugins: ["vscode"] },
  ],
  tests: [
    test("plugins/agents/test/a.team.test.ts", ["gitlab", "scripts", "pages"], ["team"]),
    test("plugins/pages/test/p.team.test.ts", ["gitlab"]),
    test("plugins/vscode/test/v.test.ts", [], ["vscode"]),
  ],
}
const of = (...files) => {
  const { why, ...rest } = stagesOf(files, REPO)
  return rest
}
const ALL = { ...everything(REPO, ""), why: undefined }

describe("stagesOf: what a change has to prove", () => {
  it("runs the repository's own stage alone for what is no code of a stage", () => {
    const none = { all: false, stages: ["repo"], team: [], build: [], pack: false }
    expect(of("CLAUDE.md", "docs/adr/0001.md", "website/astro.config.mjs", "test/a.ts")).toEqual(
      none,
    )
    expect(of()).toEqual(none)
  })

  it("runs a plugin alone, with the example that lists it", () => {
    expect(of("plugins/vscode/src/a.ts", "README.md")).toEqual({
      all: false,
      stages: ["repo", "vscode"],
      team: [],
      build: ["vscode"],
      pack: false,
    })
  })

  it("adds the tests that start the plugin without declaring it", () => {
    expect(of("plugins/gitlab/src/a.ts")).toEqual({
      all: false,
      stages: ["repo", "gitlab"],
      team: ["plugins/agents/test/a.team.test.ts", "plugins/pages/test/p.team.test.ts"],
      build: ["team"],
      pack: false,
    })
  })

  it("adds the plugins that need it, whose tests then run once, in their stage", () => {
    const chosen = of("plugins/scripts/src/a.ts")
    expect(chosen.stages).toEqual(["repo", "pages", "scripts"])
    expect(chosen.team).toEqual(["plugins/agents/test/a.team.test.ts"])
  })

  it("runs everything for a package, the root's files and what it does not know", () => {
    for (const file of [
      "packages/sdk/src/a.ts",
      "packages/sandbox/src/a.ts",
      "pnpm-lock.yaml",
      "biome.json",
      "tsconfig.base.json",
      "vitest.config.ts",
      ".github/workflows/ci.yml",
      "new-folder/a.ts",
      "plugins/gone/src/a.ts",
    ]) {
      const { why, ...rest } = stagesOf(["plugins/vscode/src/a.ts", file], REPO)
      expect(why).toBe(`${file} changed`)
      expect({ ...rest, why: undefined }).toEqual(ALL)
    }
    expect(ALL.stages).toHaveLength(5 + REPO.plugins.length)
    expect(ALL.team).toEqual([])
    expect(ALL.pack).toBe(true)
  })

  it("runs an example, and the plugins whose tests run it", () => {
    expect(of("examples/hello/daive.config.ts")).toMatchObject({
      stages: ["repo", "examples"],
      build: ["hello"],
    })
    expect(of("examples/team/fixtures/seeds/ready/seed.yaml")).toMatchObject({
      stages: ["repo", "examples", "agents"],
      build: ["team"],
    })
  })

  it("checks the archives for what they are made of", () => {
    expect(of("plugins/gitlab/package.json").pack).toBe(true)
    expect(of("plugins/gitlab/tsconfig.build.json").pack).toBe(true)
    expect(of("scripts/pack-check.mjs").pack).toBe(true)
    expect(of("website/src/content/docs/docs/guides/start.mdx").pack).toBe(true)
    expect(of("website/src/content/docs/docs/guides/test.mdx").pack).toBe(false)
  })
})

describe("stagesNamed: the stages I ask for", () => {
  it("runs them and nothing else, and refuses one that is not", () => {
    expect(stagesNamed(["scripts"], REPO)).toMatchObject({
      stages: ["scripts"],
      team: [],
      build: [],
    })
    expect(() => stagesNamed(["script"], REPO)).toThrow(/No stage script\. The stages: repo, sdk/)
  })
})

describe("jobsOf: the jobs of the CI", () => {
  it("gives each stage one, and the core three, one of which lints and typechecks", () => {
    expect(jobsOf(["gitlab", "core"]).map(({ name, checks }) => [name, checks])).toEqual([
      ["gitlab", true],
      ["core 1/3", true],
      ["core 2/3", false],
      ["core 3/3", false],
    ])
  })
})

describe("the repository", () => {
  it("is read: its plugins, its examples, and the tests that start others", () => {
    const repo = repository()
    expect(repo.plugins.length).toBeGreaterThan(0)
    expect(repo.examples.some((one) => one.plugins.length > 1)).toBe(true)
    expect(repo.tests.some((one) => one.others.length > 0)).toBe(true)
  })

  it("is asked to git", () => {
    expect(Array.isArray(changedSince("HEAD"))).toBe(true)
  })
})
