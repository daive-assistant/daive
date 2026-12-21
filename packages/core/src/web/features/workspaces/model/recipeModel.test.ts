import { DEFAULT_WORKTREE_RECIPE, type RecipePreview } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  gainOf,
  rowsOf,
  sameRecipe,
  visibleRowsOf,
  withChoice,
  withEnv,
  withPorts,
  withSetup,
  withSetupMinutes,
} from "./recipeModel.ts"

const group = (name: string, files: number, folders: number, examples: Array<string> = [name]) => ({
  name,
  files,
  folders,
  examples,
})

const preview = (over: Partial<RecipePreview> = {}): RecipePreview => ({
  workspace: "api",
  groups: [
    group("node_modules", 0, 12, ["node_modules", "packages/a/node_modules"]),
    group(".env.local", 2, 0, [".env.local", "apps/web/.env.local"]),
    group("settings.local.json", 1, 0),
    group("dist", 0, 9),
    group("coverage", 0, 1),
  ],
  more: 4,
  truncated: false,
  noClone: null,
  lockfile: null,
  suggestedSetup: null,
  last: null,
  readAt: 0,
  ...over,
})

describe("rowsOf", () => {
  it("takes what a new worktree gets by default, and marks the secrets", () => {
    const rows = rowsOf(preview(), DEFAULT_WORKTREE_RECIPE)
    expect(rows.map((row) => [row.name, row.taken, row.secret])).toEqual([
      ["node_modules", true, false],
      [".env.local", true, true],
      ["settings.local.json", false, true],
      ["dist", false, false],
      ["coverage", false, false],
    ])
  })

  it("follows my choices where they disagree with the defaults", () => {
    const recipe = {
      ...DEFAULT_WORKTREE_RECIPE,
      choices: [
        { name: "node_modules", take: false },
        { name: "dist", take: true },
      ],
    }
    const rows = rowsOf(preview(), recipe)
    expect(rows.map((row) => row.taken)).toEqual([false, true, false, true, false])
  })

  it("keeps the order it was read in, and the examples that are not the root's", () => {
    const rows = rowsOf(preview(), DEFAULT_WORKTREE_RECIPE)
    expect(rows[0]?.examples).toEqual(["packages/a/node_modules"])
    expect(rows[3]?.examples).toEqual([])
  })
})

describe("gainOf", () => {
  it("counts the files and folders a new worktree gets", () => {
    const rows = rowsOf(preview(), DEFAULT_WORKTREE_RECIPE)
    expect(gainOf(rows, preview())).toEqual({ files: 2, folders: 12 })
  })

  it("counts no folder where the disk cannot clone", () => {
    const noClone = preview({ noClone: { key: "core.workspaces.noClone.disk" } })
    expect(gainOf(rowsOf(noClone, DEFAULT_WORKTREE_RECIPE), noClone)).toEqual({
      files: 2,
      folders: 0,
    })
  })

  it("follows each switch", () => {
    const recipe = withChoice(DEFAULT_WORKTREE_RECIPE, "node_modules", false)
    expect(gainOf(rowsOf(preview(), recipe), preview())).toEqual({ files: 2, folders: 0 })
    const more = withChoice(recipe, "dist", true)
    expect(gainOf(rowsOf(preview(), more), preview())).toEqual({ files: 2, folders: 9 })
  })
})

describe("withChoice", () => {
  it("keeps a choice only where it disagrees with the defaults", () => {
    const off = withChoice(DEFAULT_WORKTREE_RECIPE, "node_modules", false)
    expect(off.choices).toEqual([{ name: "node_modules", take: false }])
    expect(withChoice(off, "node_modules", true).choices).toEqual([])
    expect(withChoice(DEFAULT_WORKTREE_RECIPE, "dist", false).choices).toEqual([])
    expect(withChoice(DEFAULT_WORKTREE_RECIPE, "dist", true).choices).toEqual([
      { name: "dist", take: true },
    ])
  })

  it("changes nothing else of the recipe", () => {
    const recipe = {
      ...DEFAULT_WORKTREE_RECIPE,
      ports: 3,
      env: [{ name: "PORT", value: "{port}" }],
    }
    const next = withChoice(recipe, "dist", true)
    expect(next.ports).toBe(3)
    expect(next.env).toEqual(recipe.env)
  })
})

describe("visibleRowsOf", () => {
  const many = preview({
    groups: Array.from({ length: 12 }, (_, i) => group(`out${i}`, 0, 1)),
    more: 2,
  })

  it("shows the first rows and counts what is left alone, the rest included", () => {
    const rows = rowsOf(many, DEFAULT_WORKTREE_RECIPE)
    const visible = visibleRowsOf(rows, many, false)
    expect(visible.shown).toHaveLength(8)
    expect(visible.hidden).toBe(4)
    expect(visible.more).toBe(2)
  })

  it("never hides a row that is taken", () => {
    const recipe = withChoice(DEFAULT_WORKTREE_RECIPE, "out11", true)
    const visible = visibleRowsOf(rowsOf(many, recipe), many, false)
    expect(visible.shown.map((row) => row.name)).toContain("out11")
    expect(visible.hidden).toBe(3)
  })

  it("shows every row on request", () => {
    const rows = rowsOf(many, DEFAULT_WORKTREE_RECIPE)
    expect(visibleRowsOf(rows, many, true).hidden).toBe(0)
  })
})

describe("sameRecipe", () => {
  it("does not depend on the order of the choices", () => {
    const a = {
      ...DEFAULT_WORKTREE_RECIPE,
      choices: [
        { name: "a", take: true },
        { name: "b", take: false },
      ],
    }
    const b = {
      ...DEFAULT_WORKTREE_RECIPE,
      choices: [
        { name: "b", take: false },
        { name: "a", take: true },
      ],
    }
    expect(sameRecipe(a, b)).toBe(true)
    expect(sameRecipe(a, DEFAULT_WORKTREE_RECIPE)).toBe(false)
  })
})

describe("the ports and the variables of the form", () => {
  it("keeps the ports typed between 0 and 10", () => {
    expect(withPorts(DEFAULT_WORKTREE_RECIPE, "3").ports).toBe(3)
    expect(withPorts(DEFAULT_WORKTREE_RECIPE, "42").ports).toBe(10)
    expect(withPorts(DEFAULT_WORKTREE_RECIPE, "-1").ports).toBe(0)
    expect(withPorts(DEFAULT_WORKTREE_RECIPE, "").ports).toBe(0)
  })

  it("adds, changes and removes a variable in its place", () => {
    const one = withEnv(DEFAULT_WORKTREE_RECIPE, 0, { name: "PORT", value: "{port}" })
    const two = withEnv(one, 1, { name: "API", value: "x" })
    expect(withEnv(two, 0, { name: "PORT", value: "{port+1}" }).env).toEqual([
      { name: "PORT", value: "{port+1}" },
      { name: "API", value: "x" },
    ])
    expect(withEnv(two, 0, null).env).toEqual([{ name: "API", value: "x" }])
    expect(DEFAULT_WORKTREE_RECIPE.env).toEqual([])
  })
})

describe("the setup command", () => {
  it("is none while its field is empty, and keeps its minutes as I type", () => {
    const typed = withSetup(DEFAULT_WORKTREE_RECIPE, "pnpm install")
    expect(typed.setup).toEqual({ command: "pnpm install", timeoutMinutes: 10 })
    const longer = withSetupMinutes(typed, "25")
    expect(withSetup(longer, "pnpm i").setup).toEqual({ command: "pnpm i", timeoutMinutes: 25 })
    expect(withSetup(longer, "").setup).toBeNull()
  })

  it("stops after 1 to 60 minutes, and has none without a command", () => {
    const typed = withSetup(DEFAULT_WORKTREE_RECIPE, "make")
    expect(withSetupMinutes(typed, "90").setup?.timeoutMinutes).toBe(60)
    expect(withSetupMinutes(typed, "0").setup?.timeoutMinutes).toBe(1)
    expect(withSetupMinutes(typed, "").setup?.timeoutMinutes).toBe(1)
    expect(withSetupMinutes(DEFAULT_WORKTREE_RECIPE, "5")).toBe(DEFAULT_WORKTREE_RECIPE)
  })
})
