import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import type { PermissionMode } from "../sessions/PermissionMode.ts"
import {
  type Behind,
  type Grant,
  grantFromFile,
  ME_GRANT,
  MODE_ORDER,
  modeAtMost,
  NARROWEST,
  narrow,
  StoredGrant,
} from "./Grant.ts"

const BEHINDS: ReadonlyArray<Behind> = ["me", "rule", "nobody"]
const behindRank = (behind: Behind) => BEHINDS.indexOf(behind)
const modeRank = (mode: PermissionMode) => MODE_ORDER.indexOf(mode)

/** Every grant of the given values, field by field. */
const grantsOf = (values: {
  readonly counts: ReadonlyArray<number>
  readonly budgets: ReadonlyArray<number | null>
  readonly gestures: ReadonlyArray<boolean>
}): ReadonlyArray<Grant> =>
  BEHINDS.flatMap((behind) =>
    MODE_ORDER.flatMap((maxMode) =>
      [false, true].flatMap((shadow) =>
        values.gestures.flatMap((gesture) =>
          values.counts.flatMap((count) =>
            values.budgets.map(
              (budgetUsd): Grant => ({
                behind,
                maxMode,
                depth: count,
                starts: count,
                budgetUsd,
                shadow,
                gesture,
              }),
            ),
          ),
        ),
      ),
    ),
  )

/** 3 `behind` × 4 modes × 2 `shadow` × 2 `gesture` × {0, 1, 5} × {null, 0, 3}. */
const ALL = grantsOf({ counts: [0, 1, 5], budgets: [null, 0, 3], gestures: [false, true] })

/** Whether `a` may do no more than `b`, field by field (`gesture` aside). */
const noWider = (a: Grant, b: Grant): boolean =>
  behindRank(a.behind) >= behindRank(b.behind) &&
  modeRank(a.maxMode) <= modeRank(b.maxMode) &&
  a.depth <= b.depth &&
  a.starts <= b.starts &&
  (b.budgetUsd === null || (a.budgetUsd !== null && a.budgetUsd <= b.budgetUsd)) &&
  (!b.shadow || a.shadow)

const same = (a: Grant, b: Grant) => JSON.stringify(a) === JSON.stringify(b)

describe("narrow", () => {
  it("never widens a field of either side, and never gives a gesture", () => {
    for (const parent of ALL) {
      for (const asked of ALL) {
        const child = narrow(parent, asked)
        if (!noWider(child, parent) || !noWider(child, asked) || child.gesture) {
          assert.fail(`${JSON.stringify(parent)} narrowed by ${JSON.stringify(asked)}`)
        }
      }
    }
  })

  it("is idempotent: narrowing again by the same changes nothing", () => {
    for (const parent of ALL) {
      for (const asked of ALL) {
        const once = narrow(parent, asked)
        assert.isTrue(same(narrow(once, asked), once))
      }
    }
  })

  it("is associative", () => {
    const some = grantsOf({ counts: [0, 5], budgets: [null, 3], gestures: [true] })
    for (const a of some) {
      for (const b of some) {
        for (const c of some) {
          if (!same(narrow(narrow(a, b), c), narrow(a, narrow(b, c)))) {
            assert.fail(`${JSON.stringify([a, b, c])}`)
          }
        }
      }
    }
  })

  it("gives the narrowest whatever it meets the narrowest with", () => {
    for (const grant of ALL) {
      assert.deepStrictEqual(narrow(grant, NARROWEST), NARROWEST)
      assert.deepStrictEqual(narrow(NARROWEST, grant), NARROWEST)
    }
  })

  it("keeps the parent's field for one it is not asked, and never goes under 0", () => {
    assert.deepStrictEqual(narrow(ME_GRANT, {}), { ...ME_GRANT, gesture: false })
    assert.deepStrictEqual(narrow(ME_GRANT, { depth: -1, starts: -3 }), {
      ...ME_GRANT,
      depth: 0,
      starts: 0,
      gesture: false,
    })
    assert.strictEqual(narrow(ME_GRANT, { maxMode: "default" }).maxMode, "default")
    assert.strictEqual(
      narrow({ ...ME_GRANT, maxMode: "plan" }, { maxMode: "auto" }).maxMode,
      "plan",
    )
    assert.strictEqual(narrow(ME_GRANT, { budgetUsd: 2 }).budgetUsd, 2)
    assert.strictEqual(narrow({ ...ME_GRANT, budgetUsd: 1 }, { budgetUsd: null }).budgetUsd, 1)
  })
})

describe("modeAtMost", () => {
  it("gives what is asked when it does no more without me, else the most, in the modes' order", () => {
    assert.strictEqual(modeAtMost("auto", "default"), "default")
    assert.strictEqual(modeAtMost("acceptEdits", "default"), "default")
    assert.strictEqual(modeAtMost("default", "default"), "default")
    assert.strictEqual(modeAtMost("plan", "default"), "plan")
    assert.strictEqual(modeAtMost("default", "acceptEdits"), "default")
    assert.strictEqual(modeAtMost("auto", "acceptEdits"), "acceptEdits")
    assert.strictEqual(modeAtMost("default", "plan"), "plan")
    assert.strictEqual(modeAtMost("auto", "auto"), "auto")
    assert.strictEqual(modeAtMost(undefined, "acceptEdits"), "acceptEdits")
  })
})

describe("a grant read from a file", () => {
  const File = Schema.Struct({ name: Schema.String, grant: StoredGrant })
  const read = Schema.decodeUnknownSync(File)

  it("reads as it is when every field is there and known", () => {
    assert.deepStrictEqual(read({ name: "kept", grant: ME_GRANT }), {
      name: "kept",
      grant: ME_GRANT,
    })
    assert.deepStrictEqual(grantFromFile(ME_GRANT), ME_GRANT)
  })

  it("is the narrowest when it lacks a field, has one more, an unknown mode or a text for a number", () => {
    const { gesture: _gesture, ...missing } = ME_GRANT
    for (const grant of [
      missing,
      { ...ME_GRANT, unknown: true },
      { ...ME_GRANT, maxMode: "bypassPermissions" },
      { ...ME_GRANT, depth: "16" },
      { ...ME_GRANT, depth: 1.5 },
      "me",
      null,
    ]) {
      // The rest of the file reads all the same.
      assert.deepStrictEqual(read({ name: "kept", grant }), { name: "kept", grant: NARROWEST })
    }
  })

  it("is the narrowest when its key is absent", () => {
    assert.deepStrictEqual(read({ name: "kept" }), { name: "kept", grant: NARROWEST })
  })

  it("is written as it is", () => {
    const written = Schema.encodeSync(File)({ name: "kept", grant: ME_GRANT })
    assert.deepStrictEqual(JSON.parse(JSON.stringify(written)), { name: "kept", grant: ME_GRANT })
  })
})
