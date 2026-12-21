import { describe, expect, it } from "@effect/vitest"
import { keysIn } from "./reference.ts"

describe("keysIn", () => {
  const teams = ["ENG", "WEB"]

  it("finds the keys of known teams in a branch, each once", () => {
    expect(keysIn("ada/eng-31-export-as-csv", teams)).toEqual(["ENG-31"])
    expect(keysIn("eng-31-and-web-7-and-eng-31", teams)).toEqual(["ENG-31", "WEB-7"])
    expect(keysIn("ENG-12", teams)).toEqual(["ENG-12"])
  })

  it("names nothing of an unknown team, nor a key inside a word or a number", () => {
    expect(keysIn("fix-utf-8-names", teams)).toEqual([])
    expect(keysIn("iso-9001", teams)).toEqual([])
    expect(keysIn("xeng-31", teams)).toEqual([])
    expect(keysIn("eng-310", ["ENG"])).toEqual(["ENG-310"])
    expect(keysIn("eng-0", teams)).toEqual([])
    expect(keysIn("main", teams)).toEqual([])
  })
})
