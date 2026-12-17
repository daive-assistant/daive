import { assert, describe, it } from "@effect/vitest"
import { DRAFT_DAIVE_FOLDER, draftFileDigest, followedByDefault, isDraftPath } from "./Drafts.ts"

describe("isDraftPath", () => {
  it("takes a relative path inside the draft", () => {
    assert.isTrue(isDraftPath("document.json"))
    assert.isTrue(isDraftPath("parts/intro/text.md"))
  })

  it("refuses what leaves the folder, what is empty, and Daive's own files", () => {
    for (const path of ["", "/etc/passwd", "../x", "a/../x", "a//b", "./a", "a\\b", "a\0b"]) {
      assert.isFalse(isDraftPath(path), path)
    }
    assert.isFalse(isDraftPath(`${DRAFT_DAIVE_FOLDER}/draft.json`))
    // Only the draft's own top folder is Daive's: the same name deeper is a file of the draft.
    assert.isTrue(isDraftPath(`a/${DRAFT_DAIVE_FOLDER}/x`))
  })
})

describe("followedByDefault", () => {
  it("follows files outside dot folders and node_modules", () => {
    assert.isTrue(followedByDefault("README.md"))
    assert.isTrue(followedByDefault(".gitignore"))
    assert.isTrue(followedByDefault("scripts/run.ts"))
    assert.isFalse(followedByDefault(".cache/x"))
    assert.isFalse(followedByDefault("a/node_modules/x.js"))
  })
})

describe("draftFileDigest", () => {
  it("changes with the text and not with anything else", () => {
    assert.strictEqual(draftFileDigest("a"), draftFileDigest("a"))
    assert.notStrictEqual(draftFileDigest("a"), draftFileDigest("b"))
  })
})
