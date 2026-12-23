import { assert, describe, it } from "@effect/vitest"
import { draftTitleOf, isShownAt, referencesOf } from "./note.ts"

const ID = "22222222-2222-4222-8222-222222222222"

describe("what I am looking at", () => {
  it("is named by what follows the page's own name", () => {
    assert.deepStrictEqual(referencesOf("/p/linear/issue/ENG-31?x=1"), ["ENG-31"])
    assert.deepStrictEqual(referencesOf("/p/gitlab/mr/team%2Fapi!42/changes"), [
      "team/api!42/changes",
      "team/api!42",
    ])
    assert.deepStrictEqual(referencesOf(`/p/notion/page/${ID}`), [
      `https://app.notion.com/p/${ID.replaceAll("-", "")}`,
    ])
  })

  it("is nothing on a list, a page of the core, or a malformed address", () => {
    for (const route of ["/", "/p/gitlab", "/p/gitlab/mr", "/sessions/abc", "/p/a/b/%zz"]) {
      assert.deepStrictEqual(referencesOf(route), [])
    }
  })

  it("is a target only when its page is the one shown", () => {
    assert.isTrue(isShownAt("/p/gitlab/mr/team/api!42", "/p/gitlab/mr/team%2Fapi!42/changes?a=1"))
    assert.isTrue(isShownAt("/p/linear/issue/ENG-3", "/p/linear/issue/ENG-3"))
    assert.isFalse(isShownAt("/p/linear/issue/ENG-3", "/p/linear/issue/ENG-31"))
    assert.isFalse(isShownAt("/", "/p/linear"))
  })
})

describe("the title of a draft", () => {
  it("is its first line that says something", () => {
    assert.strictEqual(draftTitleOf("\n  An idea \nmore"), "An idea")
    assert.isNull(draftTitleOf(" \n"))
  })
})
