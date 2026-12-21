import type { ReceiptSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { seenOf } from "./seenModel.ts"

const summary = (more: Partial<ReceiptSummary> = {}): ReceiptSummary => ({
  signal: "stale",
  files: 2,
  ran: 6,
  failed: 1,
  editedAfter: ["src/billing/invoice.ts"],
  editedAfterCount: 1,
  check: { checks: ["test"], outcome: "passed", by: "claude", at: 1765964460000 },
  ...more,
})

const keyOf = (text: unknown) => (text as { readonly key?: string } | null)?.key ?? null

describe("seenOf", () => {
  it("has no card without a receipt, nor when its sessions did nothing it saw", () => {
    expect(seenOf({ receipt: null, changed: null })).toBeNull()
    expect(
      seenOf({
        receipt: summary({
          signal: "quiet",
          files: 0,
          ran: 0,
          failed: 0,
          editedAfter: [],
          editedAfterCount: 0,
          check: null,
        }),
        changed: null,
      }),
    ).toBeNull()
  })

  it("says what changed after which check, the commands and what git counted since it began", () => {
    const seen = seenOf({
      receipt: summary(),
      changed: { files: 4, untracked: 1, additions: 120, deletions: 30 },
    })
    expect(seen?.flag?.signal).toBe("stale")
    expect(keyOf(seen?.flag?.label)).toBe("core.receipts.stale")
    expect(keyOf(seen?.detail)).toBe("core.receipts.seenStaleDetailAt")
    expect(seen?.ran).toEqual({
      key: "core.receipts.commandsFailed",
      params: { count: 6, failed: 1 },
    })
    expect(keyOf(seen?.files?.text)).toBe("core.receipts.sinceRunBegan")
    expect(seen?.files?.lines).toEqual({
      key: "core.receipts.lineCounts",
      params: { additions: 120, deletions: 30 },
    })
    expect(seen?.files?.hints.map(keyOf)).toEqual([
      "core.receipts.sinceRunBeganHint",
      "core.receipts.newFilesHint",
    ])
  })

  it("counts the files of its sessions when git could not count from its start", () => {
    const seen = seenOf({ receipt: summary({ signal: "fresh", editedAfter: [] }), changed: null })
    expect(keyOf(seen?.flag?.label)).toBe("core.receipts.fresh")
    expect(seen?.detail).toBeNull()
    expect(seen?.files).toEqual({
      text: { key: "core.receipts.editedBySessions", params: { count: 2 } },
      lines: null,
      hints: [],
    })
  })

  it("says a check passed when nothing was edited, and a failed check in danger", () => {
    expect(
      keyOf(
        seenOf({ receipt: summary({ signal: "fresh", files: 0 }), changed: null })?.flag?.label,
      ),
    ).toBe("core.receipts.passed")
    expect(seenOf({ receipt: summary({ signal: "failed" }), changed: null })?.flag?.tone).toBe(
      "danger",
    )
  })
})
