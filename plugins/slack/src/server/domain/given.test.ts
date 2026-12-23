import { describe, expect, it } from "@effect/vitest"
import { fitting, givenOf, MESSAGES_AT_MOST, namedIn } from "./given.ts"
import type { Written } from "./message.ts"

const wrote = (n: number, more: Partial<Written> = {}): Written => ({
  _tag: "Written",
  channel: "C0BACKEND",
  ts: `${1_766_484_000 + n}.000100`,
  thread: null,
  parent: null,
  from: "U0LEO",
  as: null,
  app: false,
  direct: false,
  text: `message ${n}`,
  files: [],
  ...more,
})
const many = Array.from({ length: 300 }, (_, n) => wrote(n))

describe("what Claude is given of the messages", () => {
  it("is a message as it reads, by the names, and only what there is to say of it", () => {
    const names = new Map([
      ["U0LEO", "Léo Martin"],
      ["U0ADA", "Ada Lovelace"],
    ])
    const known = { names, me: "U0ADA", forMe: true }
    const asked = wrote(0, { text: "<@U0ADA> ok?", files: ["log.txt"] })
    expect(namedIn([asked, wrote(1)])).toEqual(["U0LEO", "U0ADA"])
    expect(givenOf(asked, known)).toEqual({
      thread: "C0BACKEND:1766484000.000100",
      at: "2025-12-23T10:00:00.000Z",
      from: "Léo Martin",
      text: "@Ada Lovelace ok?",
      for_me: true,
      files: ["log.txt"],
    })
    const mine = wrote(1, { from: "U0ADA", thread: asked.ts, app: true })
    expect(givenOf(mine, { ...known, forMe: false })).toMatchObject({
      thread: "C0BACKEND:1766484000.000100",
      mine: true,
    })
    const app = givenOf(wrote(2, { from: "B0CI", as: "CI", app: true }), known)
    expect(app).toMatchObject({ from: "CI", app: true })
  })

  it("is the last messages, as many as fit, with the one a thread starts from", () => {
    expect(fitting(many, MESSAGES_AT_MOST)).toEqual(many.slice(100))
    expect(fitting(many, 3)).toEqual(many.slice(-3))
    expect(fitting(many, 3, true)).toEqual([many[0], ...many.slice(-2)])
    expect(fitting([], 3, true)).toEqual([])
    const long = many.map((one) => ({ ...one, text: "a".repeat(5_000) }))
    expect(fitting(long, MESSAGES_AT_MOST)).toEqual(long.slice(-11))
  })
})
