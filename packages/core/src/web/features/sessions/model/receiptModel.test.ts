import {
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
  commandNotesOf,
  editedSoFar,
  fileNoteOf,
  hasReceiptLine,
  lastReceiptKeyOf,
  linePartsOf,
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
