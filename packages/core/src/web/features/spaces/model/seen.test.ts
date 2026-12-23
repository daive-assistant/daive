import type { SpaceNews } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { modeOf } from "./mode.ts"
import { readSeen, whileAway } from "./seen.ts"

const at = (time: number) => ({ id: String(time), at: time }) as SpaceNews
const MINUTE = 60_000

describe("while I was away", () => {
  it("tells what came between my leaving and my coming back", () => {
    const news = [at(9 * MINUTE), at(4 * MINUTE), at(0)]
    expect(whileAway(news, MINUTE, 5 * MINUTE).map((one) => one.at)).toEqual([4 * MINUTE])
  })

  it("tells nothing the first time, nor after a moment", () => {
    expect(whileAway([at(5)], null, 10 * MINUTE)).toEqual([])
    expect(whileAway([at(5)], 1, MINUTE)).toEqual([])
  })

  it("reads what this browser kept, whatever it holds", () => {
    expect(readSeen('{"a":1,"b":"x"}')).toEqual({ a: 1 })
    expect(readSeen("nope")).toEqual({})
    expect(readSeen("[1]")).toEqual({})
    expect(readSeen(null)).toEqual({})
  })
})

describe("modeOf", () => {
  it("is Focus under its own address only", () => {
    expect(["/focus", "/focus/s1", "/focus?x=1"].map(modeOf)).toEqual(["focus", "focus", "focus"])
    expect(["/", "/focused", "/p/focus"].map(modeOf)).toEqual(["build", "build", "build"])
  })
})
