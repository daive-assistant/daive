import {
  literal,
  NO_WOULD_DOS,
  type OperationPreview,
  WOULD_INPUT_CHARS,
  WOULD_KEPT,
  WOULD_TEXT_CHARS,
  type WouldDos,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  askedOf,
  type HeldWrite,
  heldOn,
  mergedOf,
  TEXT_CUT_MARK,
} from "../../../../src/server/shadow/domain/wouldDos.ts"

const preview = (text: string | null): OperationPreview => ({
  operation: "gitlab.post_review",
  label: literal("Post a review"),
  target: { kind: "gitlab.merge_request", id: "1", label: "team/api!412" },
  text,
  facts: [{ label: literal("Token"), value: "secret-value" }],
})

const write = (patch: Partial<HeldWrite> = {}): HeldWrite => ({
  run: "run-1",
  session: null,
  door: "function",
  name: "gitlab.post_review",
  preview: preview("LGTM"),
  at: 1,
  ...patch,
})

/** `count` writes held one after the other on `start`. */
const holdMany = (count: number, start: WouldDos = NO_WOULD_DOS): WouldDos => {
  let kept = start
  for (let i = 0; i < count; i++) kept = heldOn(kept, write({ at: i })).next
  return kept
}

describe("what a dry run holds", () => {
  it("numbers each write `<run>#<n>` from 1, in the order held", () => {
    const kept = holdMany(3)
    assert.deepStrictEqual(
      kept.items.map((one) => one.id),
      ["run-1#1", "run-1#2", "run-1#3"],
    )
    assert.strictEqual(kept.dropped, 0)
  })

  it("keeps its preview, or what was asked when there is none, never both", () => {
    const withPreview = heldOn(NO_WOULD_DOS, write()).item
    assert.strictEqual(withPreview.preview?.text, "LGTM")
    assert.isNull(withPreview.asked)
    const asked = heldOn(
      NO_WOULD_DOS,
      write({
        door: "claude",
        name: "Bash",
        preview: null,
        input: { command: "pnpm test" },
      }),
    ).item
    assert.isNull(asked.preview)
    assert.deepStrictEqual(asked.asked, { input: '{"command":"pnpm test"}', cut: false })
  })

  it("counts what it holds past what it keeps, and goes on numbering", () => {
    const full = holdMany(WOULD_KEPT)
    const over = heldOn(full, write())
    assert.lengthOf(over.next.items, WOULD_KEPT)
    assert.strictEqual(over.next.dropped, 1)
    assert.strictEqual(over.item.id, `run-1#${WOULD_KEPT + 1}`)
    assert.strictEqual(heldOn(over.next, write()).item.id, `run-1#${WOULD_KEPT + 2}`)
  })

  it("cuts a long input and says so", () => {
    const asked = askedOf({ command: "x".repeat(WOULD_INPUT_CHARS * 2) })
    assert.isTrue(asked.cut)
    assert.strictEqual(Array.from(asked.input).length, WOULD_INPUT_CHARS)
    assert.isFalse(askedOf({ command: "ls" }).cut)
  })

  it("cuts a long preview's text and says so at its end", () => {
    const long = heldOn(
      NO_WOULD_DOS,
      write({ preview: preview("y".repeat(WOULD_TEXT_CHARS + 10)) }),
    )
    const text = long.item.preview?.text ?? ""
    assert.isTrue(text.endsWith(TEXT_CUT_MARK))
    assert.strictEqual(text.length, WOULD_TEXT_CHARS + TEXT_CUT_MARK.length)
  })

  it("scrubs the preview's text and facts, and what was asked", () => {
    const scrub = (text: string) => text.replaceAll("secret-value", "[redacted]")
    const fromPreview = heldOn(
      NO_WOULD_DOS,
      write({ preview: preview("token secret-value") }),
      scrub,
    ).item
    assert.strictEqual(fromPreview.preview?.text, "token [redacted]")
    assert.strictEqual(fromPreview.preview?.facts[0]?.value, "[redacted]")
    const fromAsk = heldOn(
      NO_WOULD_DOS,
      write({ preview: null, input: { command: "echo secret-value" } }),
      scrub,
    ).item
    assert.strictEqual(fromAsk.asked?.input, '{"command":"echo [redacted]"}')
  })

  it("merges a run and its steps in the order held, their drops summed", () => {
    const parent = heldOn(NO_WOULD_DOS, write({ at: 3 })).next
    const child = heldOn({ items: [], dropped: 2 }, write({ run: "run-2", at: 1 })).next
    const merged = mergedOf([parent, child])
    assert.deepStrictEqual(
      merged.items.map((one) => one.id),
      ["run-2#3", "run-1#1"],
    )
    assert.strictEqual(merged.dropped, 2)
  })
})
