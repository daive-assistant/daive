import {
  AssistantText,
  coreCatalogs,
  type Receipt,
  type ReceiptCommand,
  receiptsOf,
  type Text,
  ToolResult,
  ToolUse,
  UserMessage,
  VOCABULARY_ONLY,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { itemsOf } from "./conversationModel.ts"
import {
  checkPartOf,
  claimPartsOf,
  commandNotesOf,
  editedSoFar,
  fileNoteOf,
  hasReceiptLine,
  lastReceiptKeyOf,
  lastTextOf,
  linePartsOf,
  rerunOf,
  rerunWhyNot,
  showsReceipt,
  signalDetailOf,
  signalLookOf,
  turnStartsOf,
} from "./receiptModel.ts"
import { entries } from "./testing.ts"
import { turnsOf } from "./turnsModel.ts"

const catalogs = new CatalogRegistry()
for (const catalog of coreCatalogs) catalogs.register(catalog)
const say = (text: Text | null) => (text === null ? null : catalogs.render(text, "en"))

const command = (over: Partial<ReceiptCommand> = {}): ReceiptCommand => ({
  command: "npm test -- billing",
  by: "claude",
  checks: ["test"],
  outcome: "passed",
  unclear: null,
  exitCode: 0,
  seq: 3,
  at: null,
  rerun: "npm test -- billing",
  ...over,
})

const receipt = (over: Partial<Receipt> = {}): Receipt => ({
  files: [],
  filesMore: 0,
  commands: [],
  commandsMore: 0,
  ran: 0,
  failed: 0,
  signal: "quiet",
  check: null,
  weakerSince: false,
  editedAfter: [],
  editedAfterCount: 0,
  subagentAfter: false,
  costUsd: null,
  durationMs: null,
  ...over,
})

const file = (path: string, more: Partial<Receipt["files"][number]> = {}) => ({
  path,
  outside: false,
  inert: false,
  edits: 1,
  seq: 2,
  at: null,
  ...more,
})

/** The folded line as it reads: the flag, then its parts. */
const lineOf = (one: Receipt, editedBefore = true) =>
  [say(signalLookOf(one, editedBefore)?.label ?? null), ...linePartsOf(one).map(say)]
    .filter((part) => part !== null)
    .join(" · ")

describe("the receipt's line", () => {
  it("says the flag, the files, the commands and the check", () => {
    const stale = receipt({
      signal: "stale",
      files: [file("billing/invoice.mjs"), file("billing/invoice.test.mjs"), file("CHANGELOG.md")],
      commands: [command()],
      ran: 1,
      check: command(),
      editedAfter: ["billing/invoice.mjs"],
      editedAfterCount: 1,
    })
    assert.strictEqual(
      lineOf(stale),
      "Edited after the last check · 3 files · 1 command · test passed",
    )
    assert.strictEqual(
      say(signalDetailOf(stale)),
      "billing/invoice.mjs changed after npm test -- billing passed.",
    )
    assert.strictEqual(
      lineOf(
        receipt({
          signal: "failed",
          commands: [command()],
          failed: 1,
          check: command({ outcome: "failed" }),
        }),
      ),
      "A check failed · 1 command, 1 failed · test failed",
    )
  })

  it("tells a weaker check since, a check without edits, and the doubts", () => {
    const weaker = receipt({ signal: "stale", weakerSince: true, check: command() })
    assert.strictEqual(
      say(signalLookOf(weaker, true)?.label ?? null),
      "Edited after the last test run",
    )
    const fresh = receipt({ signal: "fresh", check: command() })
    assert.strictEqual(say(signalLookOf(fresh, true)?.label ?? null), "Checked after the last edit")
    assert.strictEqual(say(signalLookOf(fresh, false)?.label ?? null), "Check passed")
    assert.isNull(signalLookOf(receipt(), true))
    const piped = receipt({
      signal: "unclear",
      check: command({ outcome: "unclear", unclear: "piped" }),
    })
    assert.match(say(signalDetailOf(piped)) ?? "", /went through a pipe/)
    const subagent = receipt({ signal: "unclear", check: command(), subagentAfter: true })
    assert.match(say(signalDetailOf(subagent)) ?? "", /subagent/)
  })

  it("writes a time only when it is known", () => {
    assert.strictEqual(say(checkPartOf(command())), "test passed")
    assert.match(
      say(checkPartOf(command({ at: Date.UTC(2026, 0, 1, 10, 41) }))) ?? "",
      /^test passed \S/,
    )
    assert.isNull(checkPartOf(command({ checks: [] })))
  })

  it("notes who ran a command and how it ended, and what a file is", () => {
    assert.deepStrictEqual(
      commandNotesOf(command({ by: "me", outcome: "failed", exitCode: 1 })).map(say),
      ["by me", "exit 1"],
    )
    assert.deepStrictEqual(commandNotesOf(command({ outcome: "notRun" })).map(say), ["not run"])
    assert.deepStrictEqual(commandNotesOf(command({ outcome: "cut" })).map(say), ["stopped"])
    assert.strictEqual(say(fileNoteOf(file("CHANGELOG.md", { inert: true }))), "docs")
    assert.strictEqual(say(fileNoteOf(file("/tmp/x", { outside: true }))), "outside the folder")
  })
})

describe("which turns show a line", () => {
  it("only those that edited or ran, and not the last while it works", () => {
    const busy = receipt({ commands: [command()] })
    assert.isFalse(hasReceiptLine(receipt()))
    assert.isTrue(hasReceiptLine(busy))
    assert.isTrue(showsReceipt(busy, 0, 2, true))
    assert.isFalse(showsReceipt(busy, 1, 2, true))
    assert.isTrue(showsReceipt(busy, 1, 2, false))
    assert.isFalse(showsReceipt(undefined, 0, 1, false))
  })

  it("and those whose cost or duration is known, which the line carries", () => {
    assert.isTrue(hasReceiptLine(receipt({ costUsd: 0.42 })))
    assert.isTrue(hasReceiptLine(receipt({ durationMs: 72_000 })))
    assert.isFalse(showsReceipt(receipt({ costUsd: 0.42 }), 0, 1, true), "not while it works")
  })

  it("knows whether an edit that counts came so far", () => {
    assert.deepStrictEqual(
      editedSoFar([
        receipt(),
        receipt({ files: [file("README.md", { inert: true })] }),
        receipt({ files: [file("src/a.ts")] }),
        receipt(),
      ]),
      [false, false, true, true],
    )
  })

  it("cuts the receipts as the page cuts the turns, and r opens the last one", () => {
    const conversation = entries(
      new UserMessage({ text: "fix it" }),
      new ToolUse({ id: "t1", tool: "Edit", input: { file_path: "src/a.ts" } }),
      new ToolResult({ id: "t1", isError: false, text: "ok" }),
      new UserMessage({ text: "test it" }),
      new ToolUse({ id: "t2", tool: "Bash", input: { command: "pnpm test" } }),
      new ToolResult({ id: "t2", isError: false, text: "ok" }),
    )
    const turns = turnsOf(itemsOf(conversation), { underWay: false, cut: false })
    assert.deepStrictEqual(turnStartsOf(turns), [1, 4])
    const receipts = receiptsOf(conversation, turnStartsOf(turns), {
      folder: "/work",
      known: VOCABULARY_ONLY,
    })
    assert.deepStrictEqual(
      receipts.map((one) => one.signal),
      ["unchecked", "fresh"],
    )
    assert.strictEqual(lastReceiptKeyOf(turns, receipts, false), "receipt:turn-4")
    assert.isNull(lastReceiptKeyOf(turns, receipts, true))
  })
})

describe("running a check again", () => {
  it("runs the check the flag asks a second look at, alone and whole", () => {
    const piped = command({
      command: "cd api && pnpm test | tail -5",
      rerun: "cd api && pnpm test",
    })
    assert.strictEqual(rerunOf(receipt({ signal: "stale", check: piped })), "cd api && pnpm test")
    assert.strictEqual(rerunOf(receipt({ signal: "failed", check: piped })), "cd api && pnpm test")
    assert.strictEqual(rerunOf(receipt({ signal: "unclear", check: piped })), "cd api && pnpm test")
  })

  it("offers nothing when the check is settled, absent or cannot be told apart", () => {
    assert.isNull(rerunOf(receipt({ signal: "fresh", check: command() })))
    assert.isNull(rerunOf(receipt({ signal: "unchecked" })))
    assert.isNull(rerunOf(receipt({ signal: "quiet" })))
    assert.isNull(rerunOf(receipt({ signal: "stale", check: command({ rerun: null }) })))
    assert.isNull(rerunOf(receipt({ signal: "stale" })))
  })

  it("says why it cannot run now: Claude first, then a command already running", () => {
    assert.isNull(rerunWhyNot({ working: false, busy: false }))
    assert.strictEqual(
      say(rerunWhyNot({ working: true, busy: true })),
      "Claude is working: wait for its answer.",
    )
    assert.strictEqual(
      say(rerunWhyNot({ working: false, busy: true })),
      "A command already runs here.",
    )
  })

  it("tells the result of my own run in the folded line: who, its code, when", () => {
    const mine = command({ by: "me", outcome: "failed", exitCode: 1, at: null })
    assert.deepStrictEqual(linePartsOf(receipt({ signal: "failed", check: mine })).map(say), [
      "npm test -- billing",
      "by me",
      "exit 1",
    ])
    const passed = command({ by: "me", exitCode: 0, at: Date.UTC(2026, 0, 1, 10, 52) })
    const parts = linePartsOf(receipt({ signal: "fresh", check: passed })).map(say)
    assert.deepStrictEqual(parts.slice(0, 2), ["by me", "exit 0"])
    assert.strictEqual(parts.length, 3)
  })

  it("puts Claude's claim that tests pass beside a flag that does not back it", () => {
    const conversation = entries(
      new UserMessage({ text: "fix it" }),
      new ToolUse({ id: "t1", tool: "Bash", input: { command: "pnpm test" } }),
      new ToolResult({ id: "t1", isError: false, text: "ok" }),
      new AssistantText({ text: "Let me fix the rounding." }),
      new ToolUse({ id: "t2", tool: "Edit", input: { file_path: "src/a.ts" } }),
      new ToolResult({ id: "t2", isError: false, text: "ok" }),
      new AssistantText({ text: "Fixed. All tests pass." }),
    )
    const turns = turnsOf(itemsOf(conversation), { underWay: false, cut: false })
    const [turn] = turns
    assert.isDefined(turn)
    if (turn === undefined) return
    assert.strictEqual(lastTextOf(turn), "Fixed. All tests pass.")
    const [stale] = receiptsOf(conversation, turnStartsOf(turns), {
      folder: "/work",
      known: VOCABULARY_ONLY,
    })
    assert.isDefined(stale)
    if (stale === undefined) return
    assert.strictEqual(stale.signal, "stale")
    assert.deepStrictEqual(claimPartsOf(stale, lastTextOf(turn)).map(say), [
      "Says tests pass",
      "no passing check seen after the last edit",
    ])
    assert.deepStrictEqual(claimPartsOf(stale, "Fixed the rounding."), [])
    assert.deepStrictEqual(claimPartsOf(receipt({ signal: "fresh" }), "All tests pass."), [])
  })

  it("reads no last text in a turn that has none", () => {
    const conversation = entries(new UserMessage({ text: "hi" }))
    const [turn] = turnsOf(itemsOf(conversation), { underWay: false, cut: false })
    assert.isDefined(turn)
    if (turn !== undefined) assert.isNull(lastTextOf(turn))
  })
})
