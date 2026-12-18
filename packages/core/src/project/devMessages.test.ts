import { describe, expect, it } from "vitest"
import { type ReloadAsked, type Reloaded, toCommandOf, toServerOf } from "./devMessages.ts"

const asked: ReloadAsked = {
  v: 1,
  type: "reload",
  id: 3,
  plugins: [{ id: "hello", files: ["src/server/index.ts"] }],
}

const reloaded: Reloaded = {
  v: 1,
  type: "reloaded",
  id: 3,
  outcomes: [{ plugin: "hello", outcome: "reloaded", line: "hello reloaded in 12 ms." }],
}

describe("toServerOf", () => {
  it("reads what the command asks", () => {
    expect(toServerOf(JSON.parse(JSON.stringify(asked)))).toEqual(asked)
  })

  it("ignores an unknown message, an unknown version and a missing field", () => {
    for (const message of [
      null,
      "reload",
      { v: 1, type: "stop", id: 1 },
      { ...asked, v: 2 },
      { v: 1, type: "reload", plugins: asked.plugins },
      { v: 1, type: "reload", id: 1 },
      { ...asked, plugins: [{ id: "hello" }] },
      { ...asked, id: "3" },
      reloaded,
    ]) {
      expect(toServerOf(message), JSON.stringify(message)).toBeNull()
    }
  })
})

describe("toCommandOf", () => {
  it("reads what the server answers, and its ask to start again", () => {
    expect(toCommandOf(JSON.parse(JSON.stringify(reloaded)))).toEqual(reloaded)
    expect(toCommandOf({ ...reloaded, id: null })).toEqual({ ...reloaded, id: null })
    expect(toCommandOf({ v: 1, type: "restart", why: "memory" })).toEqual({
      v: 1,
      type: "restart",
      why: "memory",
    })
  })

  it("ignores an unknown message, an unknown version and a missing field", () => {
    for (const message of [
      undefined,
      [],
      { v: 1, type: "hello" },
      { ...reloaded, v: 0 },
      { v: 1, type: "restart" },
      { v: 1, type: "reloaded", id: 1 },
      { ...reloaded, outcomes: [{ plugin: "hello", outcome: "gone", line: "" }] },
      { ...reloaded, outcomes: [{ plugin: "hello", outcome: "kept" }] },
      { ...reloaded, id: 1.5 },
      asked,
    ]) {
      expect(toCommandOf(message), JSON.stringify(message)).toBeNull()
    }
  })
})
