import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { ReviewsWebMessages } from "./messages.ts"

describe("the reviews' catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(ReviewsWebMessages)).toEqual([])
  })
})
