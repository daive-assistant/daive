import { assert, describe, it } from "@effect/vitest"
import { commandMessageOf } from "../sessions/Command.ts"
import {
  PermissionAnswered,
  SessionEntry,
  type SessionEvent,
  TaskEnded,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "../sessions/Session.ts"
import { receiptBook, receiptsOf } from "./book.ts"
import { VOCABULARY_ONLY } from "./checks.ts"

const FOLDER = "/work/api"
const options = { folder: FOLDER, known: VOCABULARY_ONLY }

/** A conversation written step by step, one `seq` per event. */
const script = () => {
  const entries: Array<SessionEntry> = []
  let ids = 0
  const push = (event: SessionEvent, rebuilt = false) =>
    entries.push(
      new SessionEntry({
        seq: entries.length,
        at: 1_000 + entries.length,
        event,
        ...(rebuilt ? { rebuilt: true as const } : {}),
      }),
    )
  const call = (tool: string, input: unknown) => {
    const id = `t${++ids}`
    push(new ToolUse({ id, tool, input }))
    return id
  }
  const result = (id: string, text = "ok", isError = false) =>
    push(new ToolResult({ id, isError, text }))
  return {
    entries,
    push,
    call,
    result,
    message: (text: string) => push(new UserMessage({ text })),
    edit: (path: string, isError = false) =>
      result(call("Edit", { file_path: path }), "ok", isError),
    bash: (command: string, text = "ok", isError = false) =>
      result(call("Bash", { command }), text, isError),
    end: (costUsd: number | null = null) =>
      push(new TurnFinished({ error: null, costUsd, durationMs: 1000 })),
  }
}

const taskEnded = (
  toolUse: string,
  kind: "agent" | "shell",
  state: "done" | "failed" | "stopped",
) =>
  new TaskEnded({
    task: `task-${toolUse}`,
    run: null,
    toolUse,
    kind,
    label: "task",
    state,
    cause: null,
    summary: null,
    durationMs: null,
  })

const summaryOf = (entries: ReadonlyArray<SessionEntry>) => {
  const book = receiptBook(options)
  for (const entry of entries) book.add(entry)
  return book.summary()
}

describe("receiptBook", () => {
  it("says nothing of a conversation without edits or checks", () => {
    const s = script()
    s.message("hi")
    s.bash("git status")
    assert.strictEqual(summaryOf(s.entries).signal, "quiet")
    assert.strictEqual(summaryOf([]).signal, "quiet")
    assert.deepStrictEqual(receiptsOf([], [], options), [])
  })

  it("tells an edit without a check, and an edit after the last check", () => {
    const s = script()
    s.message("fix it")
    s.edit("src/a.ts")
    assert.strictEqual(summaryOf(s.entries).signal, "unchecked")
    s.bash("npm test -- billing")
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
    s.edit("src/b.ts")
    const summary = summaryOf(s.entries)
    assert.strictEqual(summary.signal, "stale")
    assert.deepStrictEqual(summary.editedAfter, ["src/b.ts"])
    assert.deepStrictEqual(summary.check?.checks, ["test"])
  })

  it("never stays fresh when an edit that counts is added", () => {
    const tails = [
      (s: ReturnType<typeof script>) => s.bash("pnpm test"),
      (s: ReturnType<typeof script>) => s.bash("pnpm lint"),
      (s: ReturnType<typeof script>) => s.bash("pnpm test | tail -5"),
      (s: ReturnType<typeof script>) => s.bash("git status"),
    ]
    for (const tail of tails) {
      const s = script()
      s.message("go")
      s.edit("src/a.ts")
      tail(s)
      s.edit("src/a.ts")
      assert.notStrictEqual(summaryOf(s.entries).signal, "fresh")
    }
  })

  it("is never fresh without a passing check after the last edit", () => {
    const s = script()
    s.message("go")
    s.bash("pnpm test", "Exit code 1\nfailed", true)
    s.edit("src/a.ts")
    s.bash("pnpm test | tail", "ok")
    const signal = summaryOf(s.entries).signal
    assert.notStrictEqual(signal, "fresh")
  })

  it("counts edits finished before the check left, in doubt edited after", () => {
    const s = script()
    s.message("go")
    // Claude calls the edit and the test at once: the test leaves before the edit is done.
    const edit = s.call("Edit", { file_path: "src/a.ts" })
    const test = s.call("Bash", { command: "pnpm test" })
    s.result(edit)
    s.result(test)
    assert.strictEqual(summaryOf(s.entries).signal, "stale")
  })

  it("lets a check answer only for its rank", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    s.edit("src/a.ts")
    s.bash("pnpm lint")
    const book = receiptBook(options)
    for (const entry of s.entries) book.add(entry)
    const receipt = book.closeTurn()
    assert.strictEqual(receipt.signal, "stale")
    assert.isTrue(receipt.weakerSince)
    assert.deepStrictEqual(receipt.check?.checks, ["test"])
    // A test after it settles it.
    s.bash("pnpm test")
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
  })

  it("fails on the last failed check of a kind since the edit", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    s.bash("npx eslint src", "Exit code 1\n2 problems", true)
    assert.strictEqual(summaryOf(s.entries).signal, "failed")
    s.bash("npx eslint src")
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
  })

  it("blames a failed or unclear test before a later lint", () => {
    const failed = script()
    failed.message("go")
    failed.edit("src/a.ts")
    failed.bash("pnpm test", "Exit code 1\n2 failed", true)
    failed.bash("pnpm lint", "Exit code 1\n2 problems", true)
    const failedReceipt = receiptsOf(failed.entries, [0], options)[0]
    assert.strictEqual(failedReceipt?.signal, "failed")
    assert.deepStrictEqual(failedReceipt?.check?.checks, ["test"])
    assert.deepStrictEqual(summaryOf(failed.entries).check?.checks, ["test"])
    const unclear = script()
    unclear.message("go")
    unclear.edit("src/a.ts")
    unclear.bash("pnpm test | tail -5")
    unclear.bash("pnpm lint | tail -5")
    const unclearReceipt = receiptsOf(unclear.entries, [0], options)[0]
    assert.strictEqual(unclearReceipt?.signal, "unclear")
    assert.deepStrictEqual(unclearReceipt?.check?.checks, ["test"])
  })

  it("does not blame the check when another command follows it", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test && git push", "Exit code 1\nrejected", true)
    const summary = summaryOf(s.entries)
    assert.strictEqual(summary.signal, "unclear")
    assert.strictEqual(summary.check?.outcome, "unclear")
  })

  it("is unclear about an error without an exit code", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test", "Something went wrong", true)
    assert.strictEqual(summaryOf(s.entries).signal, "unclear")
  })

  it("does not count a denied check as a failure", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    const id = s.call("Bash", { command: "npm test" })
    s.push(new PermissionAnswered({ requestId: id, allowed: false }))
    s.result(id, "The user doesn't want to proceed with this tool use.", true)
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.commands[0]?.outcome, "notRun")
    assert.strictEqual(receipt?.signal, "unchecked")
    assert.strictEqual(receipt?.ran, 0)
    // In the other order too.
    const t = script()
    t.message("go")
    t.edit("src/a.ts")
    const other = t.call("Bash", { command: "npm test" })
    t.result(other, "denied", true)
    t.push(new PermissionAnswered({ requestId: other, allowed: false }))
    assert.strictEqual(summaryOf(t.entries).signal, "unchecked")
  })

  it("reads the command I ran myself in place of the call", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    const id = s.call("Bash", { command: "npm test | tail" })
    s.push(new PermissionAnswered({ requestId: id, allowed: false }))
    s.result(
      id,
      `I ran it myself:\n${commandMessageOf({ command: "npm test", stdout: "ok", stderr: "", end: { _tag: "Exited", code: 0 } })}`,
      true,
    )
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.commands[0]?.by, "me")
    assert.strictEqual(receipt?.commands[0]?.command, "npm test")
    assert.strictEqual(receipt?.signal, "fresh")
  })

  it("reads a command I typed after `!`, in one message or two", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.end()
    s.message(
      commandMessageOf({
        command: "pnpm test",
        stdout: "",
        stderr: "",
        end: { _tag: "Exited", code: 1 },
      }),
    )
    assert.strictEqual(summaryOf(s.entries).signal, "failed")
    s.message("<bash-input>pnpm test</bash-input>")
    s.message("<bash-stdout>ok</bash-stdout><bash-stderr></bash-stderr>")
    // A terminal's says no end: unclear.
    const summary = summaryOf(s.entries)
    assert.strictEqual(summary.signal, "unclear")
    assert.strictEqual(summary.check?.by, "me")
  })

  it("doubts a command I ran while Claude worked, whatever its code", () => {
    const ranMine = (code: number, overlapped: boolean) =>
      commandMessageOf({
        command: "npm test -- billing",
        stdout: "",
        stderr: "",
        end: { _tag: "Exited", code },
        ...(overlapped ? { overlapped: true as const } : {}),
      })
    for (const code of [0, 1]) {
      const s = script()
      s.message("go")
      s.edit("src/a.ts")
      s.end()
      s.message(ranMine(code, true))
      const receipt = receiptsOf(s.entries, [0, s.entries.length - 1], options)[1]
      assert.strictEqual(receipt?.signal, "unclear")
      assert.strictEqual(receipt?.check?.by, "me")
      assert.strictEqual(receipt?.check?.unclear, "overlapped")
      assert.strictEqual(receipt?.check?.exitCode, code)
    }
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.end()
    s.message(ranMine(1, false))
    assert.strictEqual(summaryOf(s.entries).signal, "failed")
  })

  it("keeps a command in the background unclear, and cuts what never answered", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.result(s.call("Bash", { command: "pnpm test", run_in_background: true }), "running")
    s.call("Bash", { command: "pnpm lint" })
    s.end()
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.deepStrictEqual(
      receipt?.commands.map((command) => [command.outcome, command.unclear]),
      [
        ["unclear", "background"],
        ["cut", null],
      ],
    )
    assert.strictEqual(receipt?.signal, "unclear")
  })

  it("gives a command in the background its end at its TaskEnded", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    const passing = s.call("Bash", { command: "pnpm test", run_in_background: true })
    s.result(passing, "running")
    const failing = s.call("Bash", { command: "pnpm lint", run_in_background: true })
    s.result(failing, "running")
    const stopped = s.call("Bash", { command: "pnpm build", run_in_background: true })
    s.result(stopped, "running")
    s.end()
    s.push(taskEnded(passing, "shell", "done"))
    s.push(taskEnded(failing, "shell", "failed"))
    s.push(taskEnded(stopped, "shell", "stopped"))
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.deepStrictEqual(
      receipt?.commands.map((command) => [command.outcome, command.unclear]),
      [
        ["passed", null],
        ["failed", null],
        ["cut", null],
      ],
    )
    assert.strictEqual(summaryOf(s.entries).signal, "failed")
  })

  it("lets a subagent in the background end at its TaskEnded", () => {
    const s = script()
    s.message("go")
    const agent = s.call("Agent", { description: "explore", run_in_background: true })
    s.result(agent, "started")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    assert.strictEqual(summaryOf(s.entries).signal, "unclear")
    s.push(taskEnded(agent, "agent", "done"))
    assert.strictEqual(summaryOf(s.entries).signal, "unclear")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
    s.push(taskEnded(agent, "agent", "done"))
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
  })

  it("doubts a check a subagent worked after, not one it worked before", () => {
    const s = script()
    s.message("go")
    s.result(s.call("Task", { description: "explore" }), "found it")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    assert.strictEqual(summaryOf(s.entries).signal, "fresh")
    s.result(s.call("Agent", { description: "polish" }), "done")
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.signal, "unclear")
    assert.isTrue(receipt?.subagentAfter)
  })

  it("lists docs and files outside the folder without flagging them", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    s.edit("CHANGELOG.md")
    s.edit("/tmp/notes.ts")
    s.edit(`${FOLDER}/docs/guide.MDX`)
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.signal, "fresh")
    assert.deepStrictEqual(
      receipt?.files.map((file) => [file.path, file.outside, file.inert]),
      [
        ["docs/guide.MDX", false, true],
        ["/tmp/notes.ts", true, false],
        ["CHANGELOG.md", false, true],
        ["src/a.ts", false, false],
      ],
    )
  })

  it("keeps no control or bidi character of a path", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    s.edit("src/inv\u202eoice\u0007.ts")
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.deepStrictEqual(
      receipt?.files.map((file) => file.path),
      ["src/invoice.ts", "src/a.ts"],
    )
    assert.deepStrictEqual(receipt?.editedAfter, ["src/invoice.ts"])
    assert.deepStrictEqual(summaryOf(s.entries).editedAfter, ["src/invoice.ts"])
  })

  it("counts edits that went well, the same file once", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.edit(`${FOLDER}/src/a.ts`)
    s.edit("./src/a.ts", true)
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.files.length, 1)
    assert.strictEqual(receipt?.files[0]?.edits, 2)
  })

  it("lists at most 200 files, the rest counted", () => {
    const s = script()
    s.message("go")
    for (let index = 0; index < 250; index++) s.edit(`src/f${index}.ts`)
    const receipt = receiptsOf(s.entries, [0], options)[0]
    assert.strictEqual(receipt?.files.length, 200)
    assert.strictEqual(receipt?.filesMore, 50)
    assert.strictEqual(receipt?.files[0]?.path, "src/f249.ts")
    assert.strictEqual(summaryOf(s.entries).files, 250)
  })

  it("gives no time to entries read back, and each turn its own cost", () => {
    const s = script()
    s.message("go")
    s.edit("src/a.ts")
    s.end(0.5)
    s.message("again")
    s.bash("pnpm test")
    s.end(0.75)
    s.push(new UserMessage({ text: "later" }), true)
    s.push(new ToolUse({ id: "r1", tool: "Bash", input: { command: "pnpm lint" } }), true)
    s.push(new ToolResult({ id: "r1", isError: false, text: "ok" }), true)
    const receipts = receiptsOf(s.entries, [0, 4, 8], options)
    assert.deepStrictEqual(
      receipts.map((receipt) => receipt.costUsd),
      [0.5, 0.25, null],
    )
    assert.isNumber(receipts[1]?.commands[0]?.at)
    assert.isNull(receipts[2]?.commands[0]?.at)
    assert.strictEqual(receipts[2]?.signal, "fresh")
  })

  it("gives the same last signal however the turns are cut", () => {
    const s = script()
    s.message("one")
    s.edit("src/a.ts")
    s.bash("pnpm test")
    s.message("two")
    s.edit("src/b.ts")
    s.bash("pnpm lint")
    s.message("three")
    s.bash("git status")
    const cuts = [[0], [0, 5], [0, 5, 10], [0, 3, 7, 9]]
    const lasts = cuts.map((starts) => receiptsOf(s.entries, starts, options).at(-1)?.signal)
    assert.deepStrictEqual(lasts, ["stale", "stale", "stale", "stale"])
    assert.strictEqual(summaryOf(s.entries).signal, "stale")
  })
})
