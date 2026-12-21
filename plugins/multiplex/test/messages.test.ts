import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { MultiplexMessages } from "../src/messages.ts"

describe("the wall's catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(MultiplexMessages)).toEqual([])
  })
})
