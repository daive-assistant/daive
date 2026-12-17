import { assert, describe, it } from "@effect/vitest"
import { mentionAt, mentionTargetsOf, modeOf, pathMention, replaceMention } from "./mentionModel.ts"

describe("mentionAt", () => {
  it("finds the @ word the caret is in", () => {
    assert.deepStrictEqual(mentionAt("look at @src/ap", 15), { start: 8, end: 15, query: "src/ap" })
    assert.deepStrictEqual(mentionAt("@", 1), { start: 0, end: 1, query: "" })
    // The caret in the middle: the query stops there, the word goes on.
    assert.deepStrictEqual(mentionAt("@../../x y", 4), { start: 0, end: 8, query: "../" })
  })

  it("ignores an address, a word without @, and a caret before the @", () => {
    assert.isNull(mentionAt("me@host", 7))
    assert.isNull(mentionAt("hello", 5))
    assert.isNull(mentionAt("a @b", 2))
    assert.isNull(mentionAt("@b done", 7))
  })
})

describe("modeOf", () => {
  const agents = { prefix: "agent-" }
  const notes = { prefix: "note-" }

  it("reaches the shortcut whose prefix the word starts with", () => {
    assert.deepStrictEqual(modeOf("agent-fix", [agents, notes]), {
      _tag: "Shortcut",
      provider: agents,
      query: "fix",
    })
    assert.deepStrictEqual(modeOf("Agent-", [agents]), {
      _tag: "Shortcut",
      provider: agents,
      query: "",
    })
  })

  it("completes paths otherwise, with the shortcuts that start like the word", () => {
    assert.deepStrictEqual(modeOf("", [agents, notes]), {
      _tag: "Paths",
      query: "",
      shortcuts: [agents, notes],
    })
    assert.deepStrictEqual(modeOf("ag", [agents, notes]), {
      _tag: "Paths",
      query: "ag",
      shortcuts: [agents],
    })
    assert.deepStrictEqual(modeOf("../", [agents]), { _tag: "Paths", query: "../", shortcuts: [] })
  })
})

describe("pathMention", () => {
  it("ends a file's word with a space, keeps a folder's open, quotes a space", () => {
    assert.strictEqual(pathMention({ path: "src/a.ts", kind: "file" }), "@src/a.ts ")
    assert.strictEqual(pathMention({ path: "../..", kind: "folder" }), "@../../")
    assert.strictEqual(pathMention({ path: "My Docs/a b.md", kind: "file" }), '@"My Docs/a b.md" ')
    assert.strictEqual(pathMention({ path: "My Docs", kind: "folder" }), '@"My Docs/" ')
  })
})

describe("replaceMention", () => {
  const token = { start: 4, end: 7, query: "src" }

  it("puts the choice in place of the word, the caret after it", () => {
    assert.deepStrictEqual(replaceMention("see @sr", { ...token, end: 7 }, "@src/"), {
      text: "see @src/",
      caret: 9,
    })
  })

  it("does not double a space, and takes one with an emptied word", () => {
    assert.deepStrictEqual(replaceMention("see @sr now", token, "@src/a.ts "), {
      text: "see @src/a.ts now",
      caret: 14,
    })
    assert.deepStrictEqual(replaceMention("see @sr now", token, ""), { text: "see now", caret: 4 })
  })
})

describe("mentionTargetsOf", () => {
  const mr = { kind: "forge.merge_request", id: "42" }
  const worktree = { path: "/w/api-fix", branch: "fix", owned: true }

  it("puts the run's targets first, then the worktree, then the workspace, each once", () => {
    assert.deepStrictEqual(
      mentionTargetsOf({ workspace: "api", worktree }, [mr, { kind: "workspace", id: "api" }]),
      [mr, { kind: "workspace", id: "api" }, { kind: "worktree", id: "api:fix" }],
    )
    assert.deepStrictEqual(mentionTargetsOf({ workspace: "api", worktree: null }, []), [
      { kind: "workspace", id: "api" },
    ])
  })

  it("knows nothing until the run's targets are read, and nothing of its own outside a workspace", () => {
    assert.isUndefined(mentionTargetsOf({ workspace: "api", worktree }, null))
    assert.deepStrictEqual(mentionTargetsOf({ workspace: null, worktree: null }, []), [])
  })
})
