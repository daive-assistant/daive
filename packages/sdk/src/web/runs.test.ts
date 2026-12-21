import { assert, describe, it } from "@effect/vitest"
import { tryKeyOf } from "./runs.ts"

describe("tryKeyOf", () => {
  it("tells a command, where it runs and which attempt it is", () => {
    const tried = { workspace: "api", path: "/w/api", command: "pnpm test" }
    assert.strictEqual(tryKeyOf(tried, 1), tryKeyOf({ ...tried }, 1))
    assert.notStrictEqual(tryKeyOf(tried, 1), tryKeyOf(tried, 2))
    assert.notStrictEqual(tryKeyOf(tried, 1), tryKeyOf({ ...tried, command: "pnpm lint" }, 1))
    assert.notStrictEqual(tryKeyOf(tried, 1), tryKeyOf({ ...tried, path: "/w/api/web" }, 1))
  })
})
