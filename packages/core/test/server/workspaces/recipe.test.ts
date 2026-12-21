import { DEFAULT_WORKTREE_RECIPE, isTextKey, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  changedCopiesOf,
  FILES_AT_MOST,
  FOLDERS_AT_MOST,
  groupsOf,
  type IgnoredEntry,
  isMine,
  listOf,
  offered,
  parseIgnored,
  planRecipe,
  preparationOf,
  preparingFrom,
  probeChildOf,
  secondsOf,
  setupEndOf,
  setupLineOf,
  setupNotMine,
  suggestedSetupOf,
} from "../../../src/server/workspaces/domain/recipe.ts"

const keyOf = (text: Text) => (isTextKey(text) ? text.key.replace("core.workspaces.", "") : "?")

const file = (path: string): IgnoredEntry => ({ path, folder: false })
const folder = (path: string): IgnoredEntry => ({ path, folder: true })

const plan = (
  entries: ReadonlyArray<IgnoredEntry>,
  options: { readonly mine?: boolean; readonly noClone?: Text | null } = {},
) =>
  planRecipe({
    entries,
    recipe: DEFAULT_WORKTREE_RECIPE,
    mine: options.mine ?? true,
    noClone: options.noClone ?? null,
  })

describe("what git ignores in the main checkout", () => {
  it("reads one entry per path, a folder ending with a slash", () => {
    assert.deepStrictEqual(parseIgnored(".env.local\0node_modules/\0packages/a/node_modules/\0"), {
      entries: [file(".env.local"), folder("node_modules"), folder("packages/a/node_modules")],
      truncated: false,
    })
    const many = Array.from({ length: 5001 }, (_, n) => `f${n}`).join("\0")
    const read = parseIgnored(many)
    assert.strictEqual(read.entries.length, 5000)
    assert.isTrue(read.truncated)
  })

  it("never offers the worktrees root, what holds it, .git, .daive nor Daive's home", () => {
    const entries = [
      folder(".claude"),
      folder(".claude/worktrees"),
      folder(".claude/worktrees/x/node_modules"),
      folder(".daive"),
      file("sub/.git/config"),
      folder("state/home"),
      file("state/home/vault.json"),
      folder("node_modules"),
      file(".env"),
    ]
    assert.deepStrictEqual(
      offered(entries, [".claude/worktrees", "state/home"]).map((entry) => entry.path),
      ["node_modules", ".env"],
    )
  })

  it("keeps only the deepest of the folders git lists beside what they hold", () => {
    const entries = [
      folder("packages"),
      folder("packages/a"),
      folder("packages/a/node_modules"),
      folder("apps/web"),
      file("packages/.env"),
    ]
    assert.deepStrictEqual(
      offered(entries, []).map((entry) => entry.path),
      ["packages/a/node_modules", "apps/web", "packages/.env"],
    )
  })
})

describe("grouping what git ignores by name", () => {
  const entries = [
    folder("dist"),
    folder("node_modules"),
    folder("packages/a/node_modules"),
    folder("packages/b/node_modules"),
    file(".env.local"),
    file("apps/web/.env.local"),
    folder("coverage"),
    folder("a/b/c/node_modules"),
  ]
  const group = (taken: ReadonlyArray<string>) =>
    groupsOf(entries, (name) => taken.includes(name)).map(
      (it) => [it.name, it.files, it.folders] as const,
    )

  it("counts files and folders by the last part of the path", () => {
    assert.deepStrictEqual(group(["node_modules", ".env.local"]), [
      ["node_modules", 0, 4],
      [".env.local", 2, 0],
      ["coverage", 0, 1],
      ["dist", 0, 1],
    ])
  })

  it("puts the taken ones first, then the most numerous, then by name", () => {
    assert.deepStrictEqual(
      group(["dist"]).map(([name]) => name),
      ["dist", "node_modules", ".env.local", "coverage"],
    )
  })

  it("keeps up to three paths as examples, in the order git gave them", () => {
    const found = groupsOf(entries, () => false).find((it) => it.name === "node_modules")
    assert.deepStrictEqual(found?.examples, [
      "node_modules",
      "packages/a/node_modules",
      "packages/b/node_modules",
    ])
  })

  it("leaves out a name the contract cannot hold", () => {
    const long = "x".repeat(256)
    assert.deepStrictEqual(
      groupsOf([file(long), file("ok")], () => false).map((it) => it.name),
      ["ok"],
    )
  })
})

describe("planning what a new worktree gets", () => {
  it("takes .env, .env.*, .envrc and node_modules by default, nothing else", () => {
    const planned = plan([
      file(".env"),
      file(".env.local"),
      file(".envrc"),
      folder("node_modules"),
      folder("packages/a/node_modules"),
      folder("dist"),
      folder(".venv"),
      file("settings.local.json"),
    ])
    assert.deepStrictEqual(planned.copy, [".env", ".env.local", ".envrc"])
    assert.deepStrictEqual(planned.clone, ["node_modules", "packages/a/node_modules"])
    assert.deepStrictEqual(planned.skipped, [])
    assert.isFalse(planned.heldBack)
  })

  it("follows my choices over the defaults", () => {
    const planned = planRecipe({
      entries: [folder("node_modules"), folder("dist")],
      recipe: {
        ...DEFAULT_WORKTREE_RECIPE,
        choices: [
          { name: "node_modules", take: false },
          { name: "dist", take: true },
        ],
      },
      mine: true,
      noClone: null,
    })
    assert.deepStrictEqual(planned.clone, ["dist"])
  })

  it("holds the secrets back from a worktree that is not mine", () => {
    const planned = plan([file(".env.local"), folder("node_modules")], { mine: false })
    assert.deepStrictEqual(planned.copy, [])
    assert.deepStrictEqual(planned.clone, ["node_modules"])
    assert.deepStrictEqual(
      planned.skipped.map((skip) => [skip.path, keyOf(skip.why)]),
      [[".env.local", "skip.notMine"]],
    )
    assert.isTrue(planned.heldBack)
  })

  it("leaves every folder out where the disk cannot clone, never copies one", () => {
    const planned = plan([folder("node_modules"), file(".env")], {
      noClone: { literal: "no" },
    })
    assert.deepStrictEqual(planned.clone, [])
    assert.deepStrictEqual(planned.copy, [".env"])
    assert.deepStrictEqual(
      planned.skipped.map((skip) => [skip.path, keyOf(skip.why)]),
      [["node_modules", "skip.noClone"]],
    )
  })

  it("copies at most 200 files and clones at most 100 folders, counting the rest", () => {
    const planned = plan([
      ...Array.from({ length: FILES_AT_MOST + 3 }, (_, n) => file(`p${n}/.env`)),
      ...Array.from({ length: FOLDERS_AT_MOST + 2 }, (_, n) => folder(`p${n}/node_modules`)),
    ])
    assert.strictEqual(planned.copy.length, FILES_AT_MOST)
    assert.strictEqual(planned.clone.length, FOLDERS_AT_MOST)
    assert.strictEqual(planned.more, 5)
  })
})

describe("whether to prepare", () => {
  const ready = { ...preparingFrom(0), state: "ready" as const }

  it("is mine when I am behind it, or when Daive made the branch from the default one", () => {
    assert.isTrue(isMine("me", undefined))
    assert.isTrue(isMine("rule", true))
    assert.isFalse(isMine("rule", undefined))
    assert.isFalse(isMine("nobody", false))
  })

  it("does nothing for a worktree it did not prepare, or one ready", () => {
    assert.strictEqual(preparationOf(undefined, { me: true, busy: false }), "none")
    assert.strictEqual(preparationOf(ready, { me: true, busy: false }), "none")
  })

  it("does all that is missing when it was preparing or interrupted", () => {
    assert.strictEqual(preparationOf(preparingFrom(0), { me: false, busy: false }), "all")
    assert.strictEqual(
      preparationOf({ ...ready, state: "interrupted" }, { me: false, busy: true }),
      "all",
    )
  })

  it("adds the secrets held back only when I launch and no session works there", () => {
    const held = { ...ready, heldBack: true }
    assert.strictEqual(preparationOf(held, { me: true, busy: false }), "secrets")
    assert.strictEqual(preparationOf(held, { me: true, busy: true }), "none")
    assert.strictEqual(preparationOf(held, { me: false, busy: false }), "none")
  })
})

describe("the copies of a worktree", () => {
  it("are changed when their size or date differs, never when gone", () => {
    const copied = [
      { path: ".env.local", size: 10, mtimeMs: 1 },
      { path: ".env", size: 4, mtimeMs: 1 },
      { path: ".envrc", size: 4, mtimeMs: 1 },
    ]
    const now: Record<string, { size: number; mtimeMs: number } | null> = {
      ".env.local": { size: 12, mtimeMs: 1 },
      ".env": { size: 4, mtimeMs: 1 },
      ".envrc": null,
    }
    assert.deepStrictEqual(
      changedCopiesOf(copied, (path) => now[path] ?? null),
      [".env.local"],
    )
  })
})

describe("the lines of a run's log", () => {
  it("name a few paths, then count", () => {
    assert.strictEqual(listOf([".env.local", ".env.test"], "files"), ".env.local, .env.test")
    assert.strictEqual(
      listOf(["node_modules", "a", "b", "c"], "folders"),
      "node_modules and 3 more folders",
    )
    assert.strictEqual(secondsOf(1449), "1.4 s")
    assert.strictEqual(
      probeChildOf("packages/a/node_modules"),
      "packages/a/node_modules/.daive-probe",
    )
  })
})

describe("the setup", () => {
  it("is suggested by the lockfile at the root, and by none other", () => {
    assert.strictEqual(
      suggestedSetupOf("pnpm-lock.yaml"),
      "pnpm install --offline --frozen-lockfile",
    )
    assert.strictEqual(suggestedSetupOf("package-lock.json"), "npm ci --offline")
    assert.strictEqual(suggestedSetupOf("yarn.lock"), "yarn install --frozen-lockfile --offline")
    assert.strictEqual(suggestedSetupOf("bun.lock"), "bun install --frozen-lockfile")
    assert.isNull(suggestedSetupOf("Gemfile.lock"))
  })

  it("is done on exit 0, failed with its code otherwise, or with why it has none", () => {
    const done = setupEndOf("make", { _tag: "Exited", code: 0 }, 6200, 10)
    assert.deepStrictEqual(done, {
      command: "make",
      state: "done",
      exitCode: 0,
      durationMs: 6200,
      why: null,
    })
    assert.strictEqual(setupLineOf(done), "setup done in 6.2 s")

    const failed = setupEndOf("make", { _tag: "Exited", code: 3 }, 1000, 10)
    assert.deepInclude(failed, { state: "failed", exitCode: 3, why: null })
    assert.strictEqual(setupLineOf(failed), "setup failed: exit 3 after 1.0 s")

    const slow = setupEndOf("make", { _tag: "TimedOut", minutes: 10 }, 600_000, 10)
    assert.deepInclude(slow, { state: "failed", exitCode: null })
    assert.strictEqual(slow.why === null ? null : keyOf(slow.why), "setup.timedOut")
    assert.strictEqual(setupLineOf(slow), "setup stopped after 10 min")

    const never = setupEndOf("make", { _tag: "NotStarted" }, 5, 10)
    assert.strictEqual(never.why === null ? null : keyOf(never.why), "setup.notStarted")
    assert.strictEqual(setupLineOf(never), "setup could not start")
  })

  it("is held back on a branch that is not mine, with why", () => {
    const held = setupNotMine("make")
    assert.deepInclude(held, { state: "notRun", exitCode: null, durationMs: null })
    assert.strictEqual(held.why === null ? null : keyOf(held.why), "setup.notMine")
    assert.strictEqual(setupLineOf(held), "setup not run: this branch is not mine")
  })
})
