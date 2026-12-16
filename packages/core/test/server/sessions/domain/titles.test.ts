import { assert, describe, it } from "@effect/vitest"
import { resumedTitleOf } from "../../../../src/server/sessions/domain/titles.ts"

describe("resumedTitleOf", () => {
  const id = "0f3c9a2e-7b41-4d0e-9c55-2f1a8e6b3d70"

  it("takes the name the person gave the session", () => {
    assert.strictEqual(resumedTitleOf("  Release notes ", "/work/api", id), "Release notes")
  })

  it("is the folder and the start of the id without a name, never a summary", () => {
    assert.strictEqual(resumedTitleOf(null, "/work/api/", id), "api · 0f3c9a2e")
    assert.strictEqual(resumedTitleOf("", "/work/api", id), "api · 0f3c9a2e")
    assert.strictEqual(resumedTitleOf(null, "/", id), "/ · 0f3c9a2e")
  })
})
