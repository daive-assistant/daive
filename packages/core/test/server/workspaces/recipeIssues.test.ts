import { DEFAULT_WORKTREE_RECIPE, type WorktreeRecipe } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { recipeIssues } from "../../../src/server/workspaces/application/recipeIssues.ts"

const at = (recipe: WorktreeRecipe) => recipeIssues(recipe).map((issue) => issue.at)
const withEnv = (env: ReadonlyArray<readonly [string, string]>, ports = 5): WorktreeRecipe => ({
  ...DEFAULT_WORKTREE_RECIPE,
  ports,
  env: env.map(([name, value]) => ({ name, value })),
})

describe("recipeIssues", () => {
  it("accepts the default recipe, and a recipe with ports, variables and a setup", () => {
    assert.deepStrictEqual(recipeIssues(DEFAULT_WORKTREE_RECIPE), [])
    assert.deepStrictEqual(
      recipeIssues({
        choices: [{ name: "dist", take: true }],
        ports: 5,
        env: [
          { name: "PORT", value: "{port}" },
          { name: "API_URL", value: "http://localhost:{port+4}/{name}" },
        ],
        setup: { command: "pnpm install --offline --frozen-lockfile", timeoutMinutes: 10 },
      }),
      [],
    )
  })

  it("refuses a variable Daive keeps, or a child always gets", () => {
    assert.deepStrictEqual(
      at(
        withEnv([
          ["DAIVE_PORT", "1"],
          ["PATH", "/tmp"],
          ["CLAUDE_X", "1"],
          ["HOME", "/"],
        ]),
      ),
      ["env.0.name", "env.1.name", "env.2.name", "env.3.name"],
    )
  })

  it("refuses a variable set twice", () => {
    assert.deepStrictEqual(
      at(
        withEnv([
          ["PORT", "{port}"],
          ["PORT", "{port+1}"],
        ]),
      ),
      ["env.1.name"],
    )
  })

  it("refuses a port the worktree does not have", () => {
    assert.deepStrictEqual(at(withEnv([["PORT", "{port+7}"]])), ["env.0.value"])
    assert.deepStrictEqual(at(withEnv([["PORT", "{port+5}"]])), ["env.0.value"])
    assert.deepStrictEqual(at(withEnv([["PORT", "{port+4}"]])), [])
    assert.deepStrictEqual(at(withEnv([["PORT", "{port}"]], 0)), ["env.0.value"])
    assert.deepStrictEqual(at(withEnv([["NAME", "{name}"]], 0)), [])
  })

  it("refuses a value that is not one line of at most 200 characters", () => {
    assert.deepStrictEqual(
      at(
        withEnv([
          ["A", "one\ntwo"],
          ["B", "x".repeat(201)],
        ]),
      ),
      ["env.0.value", "env.1.value"],
    )
  })

  it("refuses more than 20 variables", () => {
    const many = Array.from({ length: 21 }, (_, i) => [`V${i}`, "1"] as const)
    assert.include(at(withEnv(many)), "env")
  })

  it("refuses a name chosen twice", () => {
    assert.deepStrictEqual(
      at({
        ...DEFAULT_WORKTREE_RECIPE,
        choices: [
          { name: "dist", take: true },
          { name: "dist", take: false },
        ],
      }),
      ["choices.1.name"],
    )
  })

  it("refuses a name with a slash", () => {
    assert.deepStrictEqual(
      at({ ...DEFAULT_WORKTREE_RECIPE, choices: [{ name: "a/b", take: true }] }),
      ["choices.0.name"],
    )
  })

  it("refuses a setup that is empty, long or on several lines", () => {
    const setup = (command: string): WorktreeRecipe => ({
      ...DEFAULT_WORKTREE_RECIPE,
      setup: { command, timeoutMinutes: 10 },
    })
    assert.deepStrictEqual(at(setup("  ")), ["setup.command"])
    assert.deepStrictEqual(at(setup("a\nb")), ["setup.command"])
    assert.deepStrictEqual(at(setup("x".repeat(501))), ["setup.command"])
    assert.deepStrictEqual(at(setup("x".repeat(500))), [])
  })
})
