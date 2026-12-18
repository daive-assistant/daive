import {
  Allow,
  AssistantText,
  AssistantThinking,
  commandMessageOf,
  PermissionAnswered,
  PermissionAsked,
  ResultDeclared,
  SessionEntry,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  blocksOf,
  callsOf,
  emptyFold,
  foldOnto,
  GROUP_FROM,
  inputSummary,
  isNew,
  itemsOf,
  lastMessageOf,
  liveFrom,
  promptParts,
  runningCallOf,
  sameValue,
  shownDraft,
  statedPurpose,
  UNTRUSTED_NOTICE,
} from "./conversationModel.ts"
import { entries, request } from "./testing.ts"

/** A value written by others, in a fence longer than any run of backticks inside it. */
const fenced = (text: string) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length))
  const fence = "`".repeat(Math.max(3, longest + 1))
  return `${UNTRUSTED_NOTICE}\n${fence}\n${text}\n${fence}`
}

const use = (id: string, tool = "Read", input: unknown = { file_path: `/work/api/${id}.ts` }) =>
  new ToolUse({ id, tool, input })
const ok = (id: string, text = "") => new ToolResult({ id, isError: false, text })

describe("itemsOf", () => {
  it("shows what a tool returned with its call, wherever the result comes", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "go" }),
        use("a"),
        use("b", "Bash", { command: "ls" }),
        ok("b", "a.ts"),
        new AssistantText({ text: "done" }),
        new ToolResult({ id: "a", isError: true, text: "missing" }),
        new TurnFinished({ error: null, costUsd: 0.1, durationMs: 900 }),
      ),
    )
    assert.deepStrictEqual(
      items.map((item) => item.kind),
      ["user", "tool", "tool", "assistant", "end"],
    )
    const [, read, bash] = items
    assert.isTrue(read?.kind === "tool" && read.result?.isError)
    assert.strictEqual(bash?.kind === "tool" ? bash.result?.text : null, "a.ts")
  })

  it("keeps thinking apart from what Claude says", () => {
    const items = itemsOf(
      entries(new AssistantThinking({ text: "hmm" }), new AssistantText({ text: "yes" })),
    )
    assert.deepStrictEqual(
      items.map((item) => item.kind),
      ["thinking", "assistant"],
    )
  })

  it("puts a request under the call that asked it, and its answer with it", () => {
    const items = itemsOf(
      entries(
        use("p", "Bash", { command: "npm test" }),
        new PermissionAsked({ request: request("p") }),
        new PermissionAnswered({ requestId: "p", allowed: true, decision: new Allow() }),
        ok("p", "passed"),
      ),
    )
    assert.strictEqual(items.length, 1)
    const [call] = items
    assert.isTrue(call?.kind === "tool" && call.request?.answer?.allowed === true)
    assert.strictEqual(call?.kind === "tool" ? call.result?.text : null, "passed")
  })

  it("shows a request with no call on its own", () => {
    const [item] = itemsOf(entries(new PermissionAsked({ request: request("x") })))
    assert.isTrue(item?.kind === "request" && item.answer === null)
  })

  it("keeps a call asked again after a resume in its first place, and its card once", () => {
    const items = itemsOf(
      entries(
        use("p", "Bash", { command: "npm test" }),
        new PermissionAsked({ request: request("p") }),
        new UserMessage({ text: "continue" }),
        use("p", "Bash", { command: "npm test" }),
        new PermissionAsked({ request: request("p") }),
      ),
    )
    assert.deepStrictEqual(
      items.map((item) => item.kind),
      ["tool", "user"],
    )
  })

  it("tells what each answer cost, from the cumulated cost, and how many tools it called", () => {
    const items = itemsOf(
      entries(
        new UserMessage({ text: "one" }),
        use("a"),
        new TurnFinished({ error: null, costUsd: 0.25, durationMs: 1000 }),
        new UserMessage({ text: "two" }),
        new TurnFinished({ error: null, costUsd: 0.4, durationMs: 500 }),
      ),
    )
    const ends = items.flatMap((item) => (item.kind === "end" ? [item] : []))
    assert.deepStrictEqual(
      ends.map(({ costUsd, tools }) => ({ costUsd, tools })),
      [
        { costUsd: 0.25, tools: 1 },
        { costUsd: 0.15000000000000002, tools: 0 },
      ],
    )
  })

  it("shows a declared result", () => {
    const [item] = itemsOf(entries(new ResultDeclared({ verdict: null, data: { pr: 42 } })))
    assert.isTrue(item?.kind === "result" && item.data.pr === 42)
  })
})

describe("blocksOf", () => {
  it(`folds ${GROUP_FROM} calls in a row or more under one group`, () => {
    const blocks = blocksOf(
      itemsOf(
        entries(
          new UserMessage({ text: "go" }),
          use("a"),
          ok("a"),
          use("b"),
          new ToolResult({ id: "b", isError: true, text: "no" }),
          use("c"),
          new AssistantText({ text: "done" }),
        ),
      ),
    )
    assert.deepStrictEqual(
      blocks.map((block) => block.kind),
      ["item", "group", "item"],
    )
    const group = blocks[1]
    assert.isTrue(group?.kind === "group" && group.tools.length === 3)
    assert.isTrue(group?.kind === "group" && group.failed === 1 && group.running?.use.id === "c")
  })

  it("shows fewer calls one by one", () => {
    const blocks = blocksOf(itemsOf(entries(use("a"), use("b"), new AssistantText({ text: "x" }))))
    assert.deepStrictEqual(
      blocks.map((block) => block.kind),
      ["item", "item", "item"],
    )
  })

  it("keeps a call whose request waits, and a question, out of any group", () => {
    const blocks = blocksOf(
      itemsOf(
        entries(
          use("a"),
          use("b"),
          use("p", "Bash", { command: "rm -rf dist" }),
          new PermissionAsked({ request: request("p") }),
          use("c"),
          use("q", "AskUserQuestion", { questions: [] }),
          use("d"),
        ),
      ),
    )
    assert.deepStrictEqual(
      blocks.map((block) => (block.kind === "item" ? block.item.kind : "group")),
      ["tool", "tool", "tool", "tool", "tool", "tool"],
    )
  })

  it("keeps the plan's updates and the subagents on their own line", () => {
    const blocks = blocksOf(
      itemsOf(
        entries(
          use("t", "TodoWrite", { todos: [] }),
          use("a"),
          use("b"),
          use("c"),
          use("s", "Task", { description: "Find callers" }),
          use("d"),
        ),
      ),
    )
    assert.deepStrictEqual(
      blocks.map((block) => (block.kind === "item" ? block.key : "group")),
      ["1", "group", "5", "6"],
    )
  })

  it("keeps a call a plugin shows open on its own line", () => {
    const calls = entries(
      use("a"),
      use("b"),
      use("p", "agent_propose_agent", {}),
      use("c"),
      use("d"),
      use("e"),
    )
    assert.deepStrictEqual(
      blocksOf(itemsOf(calls)).map((block) => (block.kind === "item" ? block.key : "group")),
      ["group"],
    )
    assert.deepStrictEqual(
      blocksOf(itemsOf(calls), (tool) => tool === "agent_propose_agent").map((block) =>
        block.kind === "item" ? block.key : "group",
      ),
      ["1", "2", "3", "group"],
    )
  })
})

describe("shownDraft", () => {
  const draft = (text: string, block: "text" | "thinking" = "text") => ({ block, text, at: 0 })

  it("shows the block Claude is writing", () => {
    const items = itemsOf(entries(new UserMessage({ text: "go" })))
    assert.deepStrictEqual(shownDraft(draft("Hel"), items), draft("Hel"))
  })

  it("hides a draft once its block landed", () => {
    const items = itemsOf(
      entries(new UserMessage({ text: "go" }), new AssistantText({ text: "Hello" })),
    )
    assert.isNull(shownDraft(draft("Hel"), items))
    assert.isNull(shownDraft(draft("Hello"), items))
  })

  it("shows a new block that starts like one of a past answer", () => {
    const items = itemsOf(
      entries(
        new AssistantText({ text: "Hello" }),
        new TurnFinished({ error: null, costUsd: 0, durationMs: 1 }),
        new UserMessage({ text: "again" }),
      ),
    )
    assert.deepStrictEqual(shownDraft(draft("Hel"), items), draft("Hel"))
  })

  it("matches a thinking draft against thinking only", () => {
    const items = itemsOf(entries(new AssistantText({ text: "Hello" })))
    assert.deepStrictEqual(shownDraft(draft("Hel", "thinking"), items), draft("Hel", "thinking"))
    assert.isNull(shownDraft(draft("  "), items))
    assert.isNull(shownDraft(null, items))
  })
})

describe("running calls", () => {
  const items = itemsOf(
    entries(
      use("old"),
      new TurnFinished({ error: null, costUsd: 0, durationMs: 1 }),
      new UserMessage({ text: "go" }),
      use("a"),
      ok("a"),
      use("b", "Bash", { command: "npm test" }),
    ),
  )

  it("tells the call under way, never one of a past answer", () => {
    assert.strictEqual(runningCallOf(items, true)?.use.id, "b")
    assert.isNull(runningCallOf(items, false))
  })

  it("ends every call once nothing is under way", () => {
    assert.strictEqual(liveFrom(items, true), 2)
    assert.strictEqual(liveFrom(items, false), Number.POSITIVE_INFINITY)
  })

  it("lists the calls for the plan", () => {
    assert.deepStrictEqual(
      callsOf(items).map((call) => call.id),
      ["old", "a", "b"],
    )
  })
})

describe("the conversation", () => {
  it("is new until I write", () => {
    assert.isTrue(isNew(itemsOf(entries(new AssistantText({ text: "hi" })))))
    assert.isFalse(isNew(itemsOf(entries(new UserMessage({ text: "hi" })))))
  })

  it("remembers my last message, to send it again", () => {
    const items = itemsOf(
      entries(new UserMessage({ text: "one" }), new UserMessage({ text: "two" })),
    )
    assert.strictEqual(lastMessageOf(items), "two")
    assert.isNull(lastMessageOf([]))
  })
})

describe("inputSummary", () => {
  it("names what a tool works on", () => {
    assert.strictEqual(inputSummary({ command: "pnpm test", timeout: 1000 }), "pnpm test")
    assert.strictEqual(inputSummary({ file_path: "/a/b.ts" }), "/a/b.ts")
    assert.strictEqual(inputSummary({ name: "Ada" }), '{"name":"Ada"}')
    assert.strictEqual(inputSummary({}), "")
    assert.strictEqual(inputSummary(null), "")
  })
})

describe("an action's prompt", () => {
  it("is what the action sent, not mine, when an action opened the session", () => {
    const sent = entries(new UserMessage({ text: "Fix the CI" }), new UserMessage({ text: "and?" }))
    assert.deepStrictEqual(
      itemsOf(sent, { promptFromAction: true }).map((item) => item.kind),
      ["prompt", "user"],
    )
    assert.deepStrictEqual(
      itemsOf(sent).map((item) => item.kind),
      ["user", "user"],
    )
    assert.isFalse(isNew(itemsOf(sent.slice(0, 1), { promptFromAction: true })))
    assert.strictEqual(
      lastMessageOf(itemsOf(sent.slice(0, 1), { promptFromAction: true })),
      "Fix the CI",
    )
  })

  it("tells the action's words from what others wrote, a fence inside included", () => {
    const description = "Please fix ```js\nx``` and `y`"
    const prompt = `Read this merge request:\n${fenced(description)}\nThen fix it.`
    assert.deepStrictEqual(promptParts(prompt), [
      { from: "action", text: "Read this merge request:" },
      { from: "others", text: description },
      { from: "action", text: "Then fix it." },
    ])
    assert.deepStrictEqual(promptParts("Just do it"), [{ from: "action", text: "Just do it" }])
    assert.deepStrictEqual(promptParts(fenced("a")), [{ from: "others", text: "a" }])
  })
})

describe("statedPurpose", () => {
  it("is what Claude said a call is for, when it said it", () => {
    assert.strictEqual(
      statedPurpose({ command: "git status", description: " Show the working tree status " }),
      "Show the working tree status",
    )
    assert.isNull(statedPurpose({ command: "git status" }))
    assert.isNull(statedPurpose({ description: "" }))
    assert.isNull(statedPurpose("git status"))
  })
})

describe("an answer I stopped", () => {
  it("keeps when I stopped it, and nothing for one that ended by itself", () => {
    const items = itemsOf([
      ...entries(new UserMessage({ text: "a" })),
      new SessionEntry({
        seq: 2,
        at: 1_700_000_000_000,
        event: new TurnFinished({ error: null, costUsd: null, durationMs: null, stopped: true }),
      }),
      ...entries(new TurnFinished({ error: null, costUsd: 0, durationMs: 1 })),
    ])
    const ends = items.flatMap((item) => (item.kind === "end" ? [item.stoppedAt] : []))
    assert.deepStrictEqual(ends, [1_700_000_000_000, null])
  })
})

describe("a command I ran myself", () => {
  const ran = commandMessageOf({
    command: "ls",
    stdout: "a.ts\n",
    stderr: "",
    end: { _tag: "Exited", code: 0 },
  })

  it("is my message, with what it ran and printed", () => {
    const [item] = itemsOf(entries(new UserMessage({ text: ran })))
    assert.isTrue(item?.kind === "user")
    assert.deepStrictEqual(item?.kind === "user" ? item.command : null, {
      command: "ls",
      stdout: "a.ts\n",
      stderr: "",
      end: { _tag: "Exited", code: 0 },
    })
  })

  it("joins a terminal's command and its output, and drops the note for Claude", () => {
    const items = itemsOf(
      entries(
        new UserMessage({
          text: "<local-command-caveat>Caveat: the messages below were generated by the user while running local commands.</local-command-caveat>",
        }),
        new UserMessage({ text: "<bash-input>git status</bash-input>" }),
        new UserMessage({
          text: "<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>",
        }),
      ),
    )
    assert.strictEqual(items.length, 1)
    const [item] = items
    assert.deepStrictEqual(item?.kind === "user" ? item.command : null, {
      command: "git status",
      stdout: "clean",
      stderr: "",
      end: null,
    })
  })

  it("leaves any other message as I wrote it", () => {
    const [item] = itemsOf(entries(new UserMessage({ text: "run `ls` please" })))
    assert.isTrue(item?.kind === "user" && item.command === undefined)
  })
})

describe("foldOnto", () => {
  /** A conversation that exercises every case of the fold: calls, results, requests, ends. */
  const all = entries(
    new UserMessage({ text: "Fix it" }),
    new AssistantThinking({ text: "Let me see" }),
    use("a"),
    use("b"),
    ok("a", "read"),
    new PermissionAsked({ request: request("b") }),
    new PermissionAnswered({ requestId: "b", allowed: true, decision: new Allow({}) }),
    ok("b", "done"),
    new PermissionAsked({ request: request("lone") }),
    new AssistantText({ text: "Fixed." }),
    new TurnFinished({ error: null, costUsd: 0.5, durationMs: 1 }),
    new UserMessage({ text: "Thanks" }),
    use("c"),
    new TurnFinished({ error: null, costUsd: 0.75, durationMs: 1, stopped: true }),
  )
  const empty = emptyFold({ promptFromAction: true })

  it("folds by morsels as it folds at once, wherever the morsels are cut", () => {
    const atOnce = foldOnto(empty, all).items
    for (let cut = 0; cut <= all.length; cut++) {
      const first = foldOnto(empty, all.slice(0, cut))
      const then = foldOnto(first, all)
      assert.deepStrictEqual(then.items, atOnce, `cut at ${cut}`)
    }
    // One entry at a time.
    let folded = empty
    for (let length = 1; length <= all.length; length++) {
      folded = foldOnto(folded, all.slice(0, length))
    }
    assert.deepStrictEqual(folded.items, atOnce)
  })

  it("leaves every item the new entries did not touch the very object it was", () => {
    const first = foldOnto(empty, all.slice(0, 4))
    const then = foldOnto(first, all.slice(0, 5))
    // `a`'s result changed `a`'s call; the message, the thought and `b` did not change.
    assert.strictEqual(then.items[0], first.items[0])
    assert.strictEqual(then.items[1], first.items[1])
    assert.notStrictEqual(then.items[2], first.items[2])
    assert.strictEqual(then.items[3], first.items[3])
    assert.notStrictEqual(then.items, first.items)
    // `before` is never changed by what follows.
    assert.strictEqual(first.items.length, 4)
    assert.isNull(first.items[2]?.kind === "tool" ? first.items[2].result : "not a call")
  })

  it("gives `before` itself when nothing new came", () => {
    const first = foldOnto(empty, all)
    assert.strictEqual(foldOnto(first, all), first)
    assert.strictEqual(foldOnto(first, [...all]), first)
  })

  it("folds a replay again, the items equal to the shown ones being those very objects", () => {
    const shown = foldOnto(empty, all)
    // The server replays the conversation, decoded again: other objects, the same content.
    const replay = all.map((entry) => new SessionEntry({ ...entry }))
    const again = foldOnto(shown, replay)
    assert.strictEqual(again.entries, replay)
    assert.strictEqual(again.items.length, shown.items.length)
    for (const [index, item] of again.items.entries()) assert.strictEqual(item, shown.items[index])
    // A replay that changed one entry: that item alone is new.
    const changed = replay.with(
      9,
      new SessionEntry({ seq: 10, at: 9, event: new AssistantText({ text: "Fixed, really." }) }),
    )
    const once = foldOnto(shown, changed)
    const at = once.items.findIndex((item) => item.seq === 10)
    for (const [index, item] of once.items.entries()) {
      if (index === at) assert.notStrictEqual(item, shown.items[index])
      else assert.strictEqual(item, shown.items[index])
    }
  })

  it("is what itemsOf gives", () => {
    assert.deepStrictEqual(foldOnto(empty, all).items, itemsOf(all, { promptFromAction: true }))
  })
})

describe("sameValue", () => {
  it("compares field by field, never by identity alone", () => {
    assert.isTrue(sameValue(use("a"), use("a")))
    assert.isFalse(sameValue(use("a"), use("b")))
    assert.isTrue(sameValue({ list: [1, { x: null }] }, { list: [1, { x: null }] }))
    assert.isFalse(sameValue({ list: [1] }, { list: [1, 2] }))
    assert.isFalse(sameValue({ a: undefined }, { b: undefined }))
  })
})
