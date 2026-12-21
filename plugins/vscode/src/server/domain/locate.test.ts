import { describe, expect, it } from "@effect/vitest"
import { locate } from "./locate.ts"

const FILE = ["a", "b", "const x = 1", "const y = 2", "c"].join("\n")

describe("locate", () => {
  it("finds a text written once, at its first line", () => {
    expect(locate(FILE, { text: "const x = 1\nconst y = 2", offset: 0 })).toBe(3)
  })

  it("adds the offset: the lines of the old text the edit kept", () => {
    expect(locate(FILE, { text: "b\nconst x = 1", offset: 1 })).toBe(3)
  })

  it("finds nothing in a text written twice", () => {
    expect(locate(`${FILE}\n${FILE}`, { text: "const x = 1", offset: 0 })).toBeNull()
  })

  it("finds nothing in a text that is not there", () => {
    expect(locate(FILE, { text: "const z = 3", offset: 0 })).toBeNull()
    expect(locate(FILE, { text: "", offset: 0 })).toBeNull()
  })

  it("reads CRLF as LF, on either side", () => {
    expect(
      locate(FILE.replaceAll("\n", "\r\n"), { text: "const x = 1\nconst y = 2", offset: 0 }),
    ).toBe(3)
    expect(locate(FILE, { text: "const x = 1\r\nconst y = 2", offset: 1 })).toBe(4)
  })

  it("finds the first line", () => {
    expect(locate(FILE, { text: "a\nb", offset: 0 })).toBe(1)
  })
})
