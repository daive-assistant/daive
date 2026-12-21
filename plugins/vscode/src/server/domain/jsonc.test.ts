import { describe, expect, it } from "@effect/vitest"
import { parseJsonc, stripJsonc } from "./jsonc.ts"

describe("jsonc", () => {
  it("reads line comments and block comments", () => {
    const text = `// My settings
{
  /* the editor */
  "editor.fontSize": 14, // big enough
  "workbench.startupEditor": "welcomePage" /* kept */
}`
    expect(parseJsonc(text)).toEqual({
      "editor.fontSize": 14,
      "workbench.startupEditor": "welcomePage",
    })
  })

  it("reads a comma before a closing bracket, in an object and in a list", () => {
    expect(parseJsonc('{ "a": [1, 2,], "b": { "c": true, }, }')).toEqual({
      a: [1, 2],
      b: { c: true },
    })
    expect(parseJsonc('{ "a": 1, // last\n }')).toEqual({ a: 1 })
  })

  it("leaves a string alone: a comment or a comma inside it is its text", () => {
    const text = '{ "url": "http://example.test/*path*/", "list": "a,]", "q": "say \\"//\\"" }'
    expect(parseJsonc(text)).toEqual({
      url: "http://example.test/*path*/",
      list: "a,]",
      q: 'say "//"',
    })
  })

  it("reads a file that starts with a byte-order mark", () => {
    expect(parseJsonc('\uFEFF{ "a": 1 }')).toEqual({ a: 1 })
  })

  it("reads an unfinished comment as the end of the file", () => {
    expect(parseJsonc('{ "a": 1 } /* never closed')).toEqual({ a: 1 })
  })

  it("says nothing for what is not JSON, and for plain JSON it changes nothing", () => {
    expect(parseJsonc("{ nope")).toBeUndefined()
    expect(parseJsonc("")).toBeUndefined()
    const plain = '{\n  "a": [1, 2]\n}'
    expect(stripJsonc(plain)).toBe(plain)
  })
})
