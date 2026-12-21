import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { RadarWebMessages } from "./messages.ts"

describe("the radar's catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(RadarWebMessages)).toEqual([])
  })
})
