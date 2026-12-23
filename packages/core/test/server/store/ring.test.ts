import { assert, describe, it } from "@effect/vitest"
import {
  distinctRows,
  gathered,
  ROWS_MAX,
  type RowAt,
  type Rung,
  ringDueAt,
  rungOf,
} from "../../../src/server/store/domain/ring.ts"

const row = (id: string | number): RowAt => ({ kind: "merge_request", id })

describe("what the signals of a service ring", () => {
  it("keeps each row once, whatever its id is written as", () => {
    assert.deepStrictEqual(distinctRows([row(1), row("1"), row("b"), row("b")]), [row(1), row("b")])
    assert.strictEqual(distinctRows([row(1), { kind: "pipeline", id: 1 }]).length, 2)
  })

  it("gathers the rows of a burst from its first signal on", () => {
    const burst = ["a", "b", "a"].reduce<Rung | null>(
      (rung, id, at) => gathered(rung, rungOf([row(id)], 100 + at)),
      null,
    )
    assert.deepStrictEqual(burst, { since: 100, whole: false, rows: [row("a"), row("b")] })
  })

  it("rings the whole instance without a row, for good, and past the most rows read alone", () => {
    const whole = { since: 1, whole: true, rows: [] }
    assert.deepStrictEqual(gathered(null, rungOf(null, 1)), whole)
    assert.deepStrictEqual(gathered(null, rungOf([], 1)), whole)
    assert.deepStrictEqual(gathered(whole, rungOf([row("a")], 2)), whole)
    assert.deepStrictEqual(gathered(rungOf([row("a")], 1), rungOf(null, 2)), whole)
    const most = Array.from({ length: ROWS_MAX }, (_, index) => row(index))
    assert.isFalse(gathered(null, rungOf(most, 1)).whole)
    assert.deepStrictEqual(gathered(rungOf(most, 1), rungOf([row("one more")], 2)), whole)
  })

  it("is due a second after the first signal, 5 s after rows, 10 s after a whole read", () => {
    const at = { since: 20_000, whole: false, wholeAt: 0, rowsAt: null, limitedUntil: null }
    assert.strictEqual(ringDueAt(at), 21_000)
    assert.strictEqual(ringDueAt({ ...at, rowsAt: 19_000 }), 24_000)
    // A whole read just made does not hold back a read of rows, nor the other way round.
    assert.strictEqual(ringDueAt({ ...at, wholeAt: 19_000 }), 21_000)
    assert.strictEqual(ringDueAt({ ...at, whole: true, wholeAt: 19_000 }), 29_000)
    assert.strictEqual(ringDueAt({ ...at, whole: true, rowsAt: 19_000 }), 21_000)
  })

  it("waits for the hour the service asked", () => {
    const at = { since: 20_000, wholeAt: 0, rowsAt: null, limitedUntil: 80_000 }
    assert.strictEqual(ringDueAt({ ...at, whole: false }), 80_000)
    assert.strictEqual(ringDueAt({ ...at, whole: true }), 80_000)
  })
})
