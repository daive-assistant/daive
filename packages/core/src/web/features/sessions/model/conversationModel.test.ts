import {
  Allow,
  AssistantText,
  AssistantThinking,
  cancelledPrefixOf,
  commandMessageOf,
  inertPluginMessages,
  lettersMessageOf,
  literal,
  PermissionAnswered,
  PermissionAsked,
  pluginMessageOf,
  ResultDeclared,
  runReportMessageOf,
  SessionEntry,
  SessionNotice,
  SessionsMessages,
  TaskEnded,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  callsOf,
  emptyFold,
  foldOnto,
  inputSummary,
  isNew,
  itemsOf,
  lastMessageOf,
  liveFrom,
  promptParts,
  reviewOfMessage,
  runningCallOf,
  SLEEP_CALL,
  sameValue,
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
  it("draws a review I sent as its card, after a wake-up too, and no other message", () => {
    const review =
      '<review id="rv_0123456789" round="2" notes="3" files="1">\nI reviewed your changes.\n</review>'
    const wake = '<daive-wake id="s1" cancelled>\nWoken by a message.\n</daive-wake>\n'
    const items = itemsOf(
      entries(
        new UserMessage({ text: review }),
        new UserMessage({ text: `${wake}${review}` }),
        new UserMessage({
          text: 'Not one: <review id="rv_0123456789" round="2" notes="3" files="1">',
        }),
      ),
    )
    assert.deepStrictEqual(
      items.map((item) => (item.kind === "user" ? (item.review?.round ?? null) : item.kind)),
      [2, 2, null],
    )
    assert.deepStrictEqual(reviewOfMessage(review), {
      id: "rv_0123456789",
      round: 2,
      notes: 3,
      files: 1,
    })
    assert.strictEqual(reviewOfMessage("<review>"), null)
  })

  it("tells on a wake-up's card how long Claude slept, and that it woke in my default mode", () => {
    const wake = '<daive-wake id="s1">\nYou asked Daive to wake you up.\n</daive-wake>'
    const lowered = new SessionNotice({
      level: "info",
      text: SessionsMessages.text("wokeInDefaultMode"),
    })
    const at = (
      seq: number,
      minutes: number,
      event: ConstructorParameters<typeof SessionEntry>[0]["event"],
    ) => new SessionEntry({ seq, at: minutes * 60_000, event })
    const items = itemsOf([
      at(1, 0, new UserMessage({ text: "fix it" })),
      at(2, 2, new ToolUse({ id: "z", tool: SLEEP_CALL, input: { minutes: 45 } })),
      at(3, 2, new TurnFinished({ error: null, costUsd: 0.1, durationMs: 900 })),
      at(4, 14, new UserMessage({ text: wake })),
      at(5, 14, lowered),
      at(6, 20, new UserMessage({ text: wake })),
    ])
    assert.deepStrictEqual(
      items.map((item) => item.kind),
      ["user", "tool", "end", "user", "user"],
    )
    const [first, second] = items.filter((item) => item.kind === "user" && item.at !== undefined)
    assert.deepStrictEqual(
      first?.kind === "user" ? [first.at, first.sleptAt, first.lowered] : null,
      [14 * 60_000, 2 * 60_000, true],
    )
    // Not lowered: the session's own mode, and nothing said.
    assert.strictEqual(second?.kind === "user" ? second.lowered : null, undefined)
  })

  it("shows the report of a task of the background where it came, before Claude goes on", () => {
    const ended = new TaskEnded({
      task: "t1",
      run: null,
      toolUse: "m1",
      kind: "monitor",
      label: "Watch the checks",
      state: "done",
      cause: null,
      summary: "The checks passed.",
      durationMs: 540_000,
    })
    const items = itemsOf(
      entries(
        new UserMessage({ text: "watch" }),
        new TurnFinished({ error: null, costUsd: 0.1, durationMs: 900 }),
        ended,
        new AssistantText({ text: "The checks passed. I merge." }),
        new TurnFinished({ error: null, costUsd: 0.2, durationMs: 400 }),
      ),
    )
    assert.deepStrictEqual(
      items.map((item) => item.kind),
      ["user", "end", "taskEnd", "assistant", "end"],
    )
    const line = items[2]
    assert.strictEqual(line?.kind === "taskEnd" ? line.event : null, ended)
  })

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

describe("the letters before a message", () => {
  const report = runReportMessageOf([
    {
      id: "run-1",
      action: "script:summarize",
      label: "Summarize",
      status: "succeeded",
      data: {},
      outside: false,
    },
  ])
  const events = '<daive-events version="1">\n</daive-events>\nAn event you listen to happened.'

  it("never draws a letter as a message of mine", () => {
    const [item] = itemsOf(entries(new UserMessage({ text: report })))
    assert.strictEqual(item?.kind, "user")
    assert.strictEqual(item?.kind === "user" ? item.text : null, "")
    assert.deepStrictEqual(item?.kind === "user" ? item.letters : null, [
      { from: "runs", text: report },
    ])
  })

  it("keeps my text after the letters, one line per letter before it", () => {
    const [item] = itemsOf(
      entries(new UserMessage({ text: lettersMessageOf([report, events], "And now?") })),
    )
    assert.strictEqual(item?.kind === "user" ? item.text : null, "And now?")
    assert.deepStrictEqual(
      item?.kind === "user" ? item.letters?.map((letter) => letter.from) : null,
      ["runs", "events"],
    )
  })

  it("leaves an ordinary message as it is", () => {
    const [item] = itemsOf(entries(new UserMessage({ text: "hi" })))
    assert.isUndefined(item?.kind === "user" ? item.letters : "not a user item")
  })
})

describe("a plugin's labelled message", () => {
  const sent = pluginMessageOf("Round 7 of 20. Goal:\nMake the unit tests pass", literal("Round 7"))

  it("is drawn as its line, never as mine, even as the first message of an action's session", () => {
    for (const promptFromAction of [false, true]) {
      const items = itemsOf(
        entries(new UserMessage({ text: sent }), new UserMessage({ text: "the flaky one" })),
        { promptFromAction },
      )
      assert.deepStrictEqual(
        items.map((item) =>
          item.kind === "user" ? [item.kind, item.text, item.label ?? null] : [item.kind],
        ),
        [
          ["user", "Round 7 of 20. Goal:\nMake the unit tests pass", literal("Round 7")],
          ["user", "the flaky one", null],
        ],
      )
    }
  })

  it("keeps the letters before it, and the line that says a wait was cancelled", () => {
    const report = '<daive-events version="1">\n</daive-events>\nAn event you listen to happened.'
    const [item] = itemsOf(
      entries(
        new UserMessage({ text: lettersMessageOf([report], `${cancelledPrefixOf("s1")}${sent}`) }),
      ),
    )
    assert.deepStrictEqual(item?.kind === "user" ? item.label : null, literal("Round 7"))
    assert.deepStrictEqual(
      item?.kind === "user" ? item.letters?.map((letter) => letter.from) : null,
      ["events"],
    )
  })
  it("is mine when I wrote its header myself: the core sent it inert", () => {
    const report = '<daive-events version="1">\n</daive-events>\nAn event you listen to happened.'
    for (const text of [
      inertPluginMessages(sent),
      lettersMessageOf([report], `${cancelledPrefixOf("s1")}${inertPluginMessages(sent)}`),
      `${cancelledPrefixOf("s1")}${inertPluginMessages(sent)}`,
    ]) {
      const [item] = itemsOf(entries(new UserMessage({ text })))
      assert.strictEqual(item?.kind, "user")
      assert.isUndefined(item?.kind === "user" ? item.label : "not a user item")
    }
  })
})
