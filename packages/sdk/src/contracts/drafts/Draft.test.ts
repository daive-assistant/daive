import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { copyIssues } from "../../i18n/index.ts"
import { coreCatalogs } from "../index.ts"
import { DraftId, draftLabelOf, draftOfLabel, isDraftId, newDraftId } from "./Draft.ts"
import { DraftMessages } from "./messages.ts"

describe("drafts", () => {
  it("makes ids that sort by age and pass the pattern", () => {
    const a = newDraftId(1_700_000_000_000, 0.1)
    const b = newDraftId(1_800_000_000_000, 0.9)
    assert.isTrue(isDraftId(a))
    assert.isTrue(isDraftId(b))
    assert.isTrue(a < b)
    assert.isTrue(Schema.is(DraftId)(a))
  })

  it("refuses what would leave the drafts' folder", () => {
    for (const id of ["../etc", "", "ABCDEF12", "abc/def12", "abc.def12"]) {
      assert.isFalse(isDraftId(id), id)
      assert.isFalse(Schema.is(DraftId)(id), id)
    }
  })

  it("ties an author's label to its draft and back", () => {
    assert.strictEqual(draftOfLabel(draftLabelOf("abc123def")), "abc123def")
    assert.isNull(draftOfLabel("fix-ci"))
    assert.isNull(draftOfLabel(null))
    assert.isNull(draftOfLabel(undefined))
  })

  it("says its sentences in a catalog of the core that follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(DraftMessages), [])
    assert.include(coreCatalogs, DraftMessages)
  })
})
