import { type ReceiptSummary, ReceiptsMessages } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { receiptMarkOf } from "./ReceiptMark.tsx"

const summary = (more: Partial<ReceiptSummary>): ReceiptSummary => ({
  signal: "quiet",
  files: 0,
  ran: 0,
  failed: 0,
  editedAfter: [],
  editedAfterCount: 0,
  check: null,
  ...more,
})

describe("receiptMarkOf", () => {
  it("says only the two signals that ask me to look", () => {
    assert.isNull(receiptMarkOf(null))
    for (const signal of ["fresh", "unchecked", "unclear", "quiet"] as const) {
      assert.isNull(receiptMarkOf(summary({ signal })), signal)
    }
    assert.strictEqual(receiptMarkOf(summary({ signal: "failed" }))?.signal, "failed")
    assert.deepStrictEqual(
      receiptMarkOf(summary({ signal: "failed" }))?.word,
      ReceiptsMessages.text("markFailed"),
    )
  })

  it("names the first file edited after the check, and how many more", () => {
    const one = receiptMarkOf(
      summary({ signal: "stale", editedAfter: ["src/a.ts"], editedAfterCount: 1 }),
    )
    assert.deepStrictEqual(one?.word, ReceiptsMessages.text("markStale"))
    assert.deepStrictEqual(
      one?.detail,
      ReceiptsMessages.text("markStaleDetail", { file: "src/a.ts", others: 0 }),
    )
    const many = receiptMarkOf(
      summary({ signal: "stale", editedAfter: ["src/a.ts", "b.ts"], editedAfterCount: 7 }),
    )
    assert.deepStrictEqual(
      many?.detail,
      ReceiptsMessages.text("markStaleDetail", { file: "src/a.ts", others: 6 }),
    )
    // A summary read from an older file may name no path.
    assert.deepStrictEqual(
      receiptMarkOf(summary({ signal: "stale" }))?.detail,
      ReceiptsMessages.text("stale"),
    )
  })
})
