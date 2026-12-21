import { DEFAULT_PREFERENCES, DEFAULT_WORKTREE_POLICY } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  CLAUDE_CODE_EFFORT,
  CLAUDE_CODE_MODEL,
  effortChoiceOf,
  modelChoiceOf,
  modelChoices,
  parkMinutesOf,
  sessionsPatch,
  worktreePolicyOf,
  worktreePreviewOf,
} from "./sessionDefaults.ts"

const ALIASES = ["opus", "sonnet", "haiku"]

describe("Settings › Sessions", () => {
  it("offers Claude Code's model and the aliases, and keeps a model set by hand", () => {
    assert.deepStrictEqual(modelChoices(null, ALIASES), [CLAUDE_CODE_MODEL, ...ALIASES])
    assert.deepStrictEqual(modelChoices("sonnet", ALIASES), [CLAUDE_CODE_MODEL, ...ALIASES])
    assert.deepStrictEqual(modelChoices("claude-opus-4-1", ALIASES), [
      CLAUDE_CODE_MODEL,
      ...ALIASES,
      "claude-opus-4-1",
    ])
    assert.strictEqual(modelChoiceOf(null), CLAUDE_CODE_MODEL)
    assert.strictEqual(modelChoiceOf("haiku"), "haiku")
  })

  it("sends sessions whole, Claude Code's model as none", () => {
    const opus = {
      ...DEFAULT_PREFERENCES,
      sessions: {
        permissionMode: "plan",
        model: "opus",
        effort: null,
        parkAfterMinutes: 10,
        atOnce: 6,
        checks: [],
      },
    } as const
    assert.deepStrictEqual(sessionsPatch(opus, { model: CLAUDE_CODE_MODEL }), {
      sessions: {
        permissionMode: "plan",
        model: null,
        effort: null,
        parkAfterMinutes: 10,
        atOnce: 6,
        checks: [],
      },
    })
    assert.deepStrictEqual(sessionsPatch(DEFAULT_PREFERENCES, { model: "sonnet" }), {
      sessions: {
        permissionMode: "default",
        model: "sonnet",
        effort: null,
        parkAfterMinutes: 10,
        atOnce: 6,
        checks: [],
      },
    })
    assert.deepStrictEqual(sessionsPatch(opus, { permissionMode: "auto" }), {
      sessions: {
        permissionMode: "auto",
        model: "opus",
        effort: null,
        parkAfterMinutes: 10,
        atOnce: 6,
        checks: [],
      },
    })
  })

  it("sends Claude Code's effort as none, and a park delay in bounds", () => {
    assert.strictEqual(effortChoiceOf(null), CLAUDE_CODE_EFFORT)
    assert.strictEqual(effortChoiceOf("high"), "high")
    assert.deepStrictEqual(
      sessionsPatch(DEFAULT_PREFERENCES, { effort: "high" }).sessions.effort,
      "high",
    )
    const high = {
      ...DEFAULT_PREFERENCES,
      sessions: { ...DEFAULT_PREFERENCES.sessions, effort: "high" },
    } as const
    assert.strictEqual(sessionsPatch(high, { effort: CLAUDE_CODE_EFFORT }).sessions.effort, null)
    assert.strictEqual(
      sessionsPatch(DEFAULT_PREFERENCES, { parkAfterMinutes: 30 }).sessions.parkAfterMinutes,
      30,
    )
    assert.strictEqual(parkMinutesOf(" 30 "), 30)
    assert.strictEqual(parkMinutesOf("1"), 1)
    for (const wrong of ["", "0", "1.5", "-3", "abc", "1441"]) assert.isNull(parkMinutesOf(wrong))
  })
})

describe("the worktrees of a new workspace", () => {
  it("takes a folder and a branch template, both filled in", () => {
    assert.deepStrictEqual(worktreePolicyOf({ root: " .worktrees ", branch: "feat/{name} " }), {
      root: ".worktrees",
      branch: "feat/{name}",
    })
    assert.isNull(worktreePolicyOf({ root: " ", branch: "{name}" }))
    assert.isNull(worktreePolicyOf({ root: ".worktrees", branch: "" }))
  })

  it("previews the branch and the folder of a session", () => {
    assert.deepStrictEqual(worktreePreviewOf(DEFAULT_WORKTREE_POLICY), {
      branch: "fix-the-login",
      folder: ".claude/worktrees/Fix-the-login",
    })
    assert.deepStrictEqual(worktreePreviewOf({ root: "./trees/", branch: "feat/{name|slug}" }), {
      branch: "feat/fix-the-login",
      folder: "trees/Fix-the-login",
    })
  })
})
