import { assert, describe, it } from "@effect/vitest"
import {
  draftOf,
  draftProblemOf,
  emptyDraft,
  hookCount,
  hookOfDraft,
  hookSummary,
  hooksOf,
  hooksPatch,
} from "./claudeHooks.ts"

const document = {
  hooks: {
    Stop: [{ hooks: [{ type: "command", command: "say done" }] }],
    PostToolUse: [
      {
        matcher: "Edit|Write",
        hooks: [
          { type: "command", command: "npx prettier --write", timeout: 30, custom: 1 },
          { type: "prompt", prompt: "Is it fine? $ARGUMENTS" },
        ],
      },
    ],
  },
}

describe("the hooks of the file", () => {
  it("are read by event, in Claude Code's order, each with its place and matcher", () => {
    const events = hooksOf(document)
    assert.deepStrictEqual(
      events.map((one) => one.event),
      ["PostToolUse", "Stop"],
    )
    assert.deepStrictEqual(events[0]?.hooks[1]?.at, { event: "PostToolUse", group: 0, index: 1 })
    assert.strictEqual(events[0]?.hooks[0]?.matcher, "Edit|Write")
    assert.strictEqual(events[1]?.hooks[0]?.matcher, null)
    assert.strictEqual(hookCount(document), 3)
  })

  it("say in a line what they run", () => {
    assert.strictEqual(hookSummary({ type: "command", command: "x", args: ["-a", "b"] }), "x -a b")
    assert.strictEqual(hookSummary({ type: "http", url: "http://h" }), "http://h")
    assert.strictEqual(hookSummary({ type: "mcp_tool", server: "s", tool: "t" }), "s › t")
  })
})

describe("a draft", () => {
  it("reads a hook and writes it back, keeping the keys the form does not know", () => {
    const entry = hooksOf(document)[0]?.hooks[0]
    assert.isDefined(entry)
    if (entry === undefined) return
    const draft = draftOf(entry)
    assert.strictEqual(draft.body, "npx prettier --write")
    assert.strictEqual(draft.timeout, "30")
    assert.deepStrictEqual(hookOfDraft({ ...draft, timeout: "" }, entry.hook), {
      type: "command",
      command: "npx prettier --write",
      custom: 1,
    })
  })

  it("says what is missing or wrong", () => {
    assert.strictEqual(draftProblemOf(emptyDraft()), "body")
    assert.strictEqual(draftProblemOf({ ...emptyDraft(), body: "x", timeout: "0" }), "timeout")
    assert.strictEqual(draftProblemOf({ ...emptyDraft(), body: "x", matcher: "(" }), "matcher")
    assert.strictEqual(draftProblemOf({ ...emptyDraft(), type: "mcp_tool", server: "s" }), "server")
    assert.strictEqual(draftProblemOf({ ...emptyDraft(), body: "x", timeout: "10" }), null)
  })
})

describe("a change of the hooks", () => {
  it("adds a hook to the group of its matcher, or a new group", () => {
    const same = hooksPatch(document, {
      _tag: "add",
      draft: { ...emptyDraft("PostToolUse"), matcher: "Edit|Write", body: "lint" },
    })
    assert.deepStrictEqual(hooksOf(same)[0]?.hooks.length, 3)
    const other = hooksPatch(document, {
      _tag: "add",
      draft: { ...emptyDraft("PreToolUse"), matcher: "Bash", body: "check" },
    })
    assert.deepStrictEqual((other.hooks as Record<string, unknown>).PreToolUse, [
      { matcher: "Bash", hooks: [{ type: "command", command: "check" }] },
    ])
  })

  it("changes a hook in place, or moves it when its event or matcher changed", () => {
    const at = { event: "Stop", group: 0, index: 0 }
    const inPlace = hooksPatch(document, {
      _tag: "update",
      at,
      draft: { ...emptyDraft("Stop"), body: "say finished" },
    })
    assert.deepStrictEqual((inPlace.hooks as Record<string, unknown>).Stop, [
      { hooks: [{ type: "command", command: "say finished" }] },
    ])
    const moved = hooksPatch(document, {
      _tag: "update",
      at,
      draft: { ...emptyDraft("SessionEnd"), body: "say bye" },
    })
    const hooks = moved.hooks as Record<string, unknown>
    assert.isUndefined(hooks.Stop)
    assert.deepStrictEqual(hooks.SessionEnd, [{ hooks: [{ type: "command", command: "say bye" }] }])
  })

  it("removes a hook, its empty group, its empty event, and an empty hooks", () => {
    const removed = hooksPatch(document, {
      _tag: "remove",
      at: { event: "PostToolUse", group: 0, index: 0 },
    })
    assert.strictEqual(hookCount(removed), 2)
    assert.deepStrictEqual(
      hooksPatch(
        { hooks: { Stop: document.hooks.Stop } },
        {
          _tag: "remove",
          at: { event: "Stop", group: 0, index: 0 },
        },
      ),
      { hooks: null },
    )
  })
})
