import { describe, expect, it } from "vitest"
import {
  type CodeLanguage,
  fenceLanguage,
  linesOf,
  monacoKind,
  monacoLanguage,
  monacoLine,
  tokenize,
} from "./codeTokens.ts"

const joined = (language: CodeLanguage, source: string) =>
  tokenize(language, source)
    .map((token) => token.text)
    .join("")

const kindOf = (language: CodeLanguage, source: string, text: string) =>
  tokenize(language, source).find((token) => token.text === text)?.kind

describe("tokenize", () => {
  const samples: ReadonlyArray<readonly [CodeLanguage, string]> = [
    ["sh", '#!/bin/sh\nset -eu\nglab mr update "$iid" --label RFR # done\necho "$DAIVE_OUTPUT"\n'],
    ["ts", 'const input = JSON.parse(process.env.DAIVE_INPUT ?? "{}")\n// count\nconsole.log(1)\n'],
    [
      "python",
      'import json, os\ninputs = json.loads(os.environ["DAIVE_INPUT"])\n# count\nprint(f"{inputs}")\n',
    ],
  ]
  it.each(samples)("gives the %s source back whole", (language, source) => {
    expect(joined(language, source)).toBe(source)
  })

  it("tells commands, flags, variables and comments apart in sh", () => {
    const source = 'glab mr update "$iid" --label RFR # done'
    expect(kindOf("sh", source, "glab")).toBe("command")
    expect(kindOf("sh", source, "--label")).toBe("flag")
    expect(kindOf("sh", source, "$iid")).toBe("variable")
    expect(kindOf("sh", source, "# done")).toBe("comment")
  })

  it("tells keywords, calls and strings apart in Python", () => {
    const source = 'def main():\n    print("hi")'
    expect(kindOf("python", source, "def")).toBe("keyword")
    expect(kindOf("python", source, "print")).toBe("command")
    expect(kindOf("python", source, '"hi"')).toBe("string")
  })

  it("cuts tokens into lines", () => {
    expect(linesOf(tokenize("sh", "a\n\nb")).map((line) => line.length)).toEqual([1, 0, 1])
  })
})

describe("JSON", () => {
  it("tells keys from strings, and keeps the source whole", () => {
    const source = '{\n  "name": "run-tests",\n  "n": -1.5e3,\n  "ok": true, "x": null\n}'
    const tokens = tokenize("json", source)
    expect(tokens.map((token) => token.text).join("")).toBe(source)
    expect(tokens.filter((token) => token.kind === "flag").map((token) => token.text)).toEqual([
      '"name"',
      '"n"',
      '"ok"',
      '"x"',
    ])
    expect(tokens.find((token) => token.kind === "string")?.text).toBe('"run-tests"')
    expect(tokens.find((token) => token.kind === "number")?.text).toBe("-1.5e3")
    expect(tokens.filter((token) => token.kind === "keyword").map((token) => token.text)).toEqual([
      "true",
      "null",
    ])
  })
})

describe("fenceLanguage", () => {
  it("knows a fence's language by its usual names, its first word only", () => {
    expect(fenceLanguage("bash")).toBe("sh")
    expect(fenceLanguage("TypeScript")).toBe("ts")
    expect(fenceLanguage("json")).toBe("json")
    expect(fenceLanguage("py title=x.py")).toBe("python")
  })

  it("leaves a language it does not know, or none, plain", () => {
    expect(fenceLanguage("rust")).toBeNull()
    expect(fenceLanguage("")).toBeNull()
    expect(fenceLanguage(undefined)).toBeNull()
  })
})

describe("monacoLanguage", () => {
  const languages = [
    { id: "plaintext", aliases: ["Plain Text", "text"], extensions: [".txt"] },
    { id: "rust", aliases: ["Rust", "rust"], extensions: [".rs", ".rlib"] },
    { id: "dockerfile", aliases: ["Dockerfile"], filenames: ["Dockerfile"] },
    { id: "yaml", aliases: ["YAML", "yaml", "YML", "yml"], extensions: [".yaml", ".yml"] },
  ]

  it("finds the language a fence names by its id, an alias, an extension or a file name", () => {
    expect(monacoLanguage("rust", languages)).toBe("rust")
    expect(monacoLanguage("rs", languages)).toBe("rust")
    expect(monacoLanguage("yml", languages)).toBe("yaml")
    expect(monacoLanguage("dockerfile", languages)).toBe("dockerfile")
  })

  it("leaves plain text, an unknown language and none plain", () => {
    expect(monacoLanguage("text", languages)).toBeNull()
    expect(monacoLanguage("brainfuck", languages)).toBeNull()
    expect(monacoLanguage("", languages)).toBeNull()
  })
})

describe("monacoLine", () => {
  it("cuts a line where Monaco's tokens start, in their kinds, putting a kind's parts together", () => {
    const line = 'fn main() { println!("hi"); }'
    const tokens = monacoLine(line, [
      { offset: 0, type: "keyword.rust" },
      { offset: 2, type: "white.rust" },
      { offset: 3, type: "identifier.rust" },
      { offset: 7, type: "delimiter.parenthesis.rust" },
      { offset: 9, type: "white.rust" },
      { offset: 10, type: "delimiter.bracket.rust" },
      { offset: 11, type: "white.rust" },
      { offset: 12, type: "identifier.rust" },
      { offset: 20, type: "delimiter.parenthesis.rust" },
      { offset: 21, type: "string.quote.rust" },
      { offset: 22, type: "string.rust" },
      { offset: 24, type: "string.quote.rust" },
      { offset: 25, type: "delimiter.parenthesis.rust" },
    ])
    expect(tokens.map((token) => token.text).join("")).toBe(line)
    expect(tokens.find((token) => token.kind === "string")?.text).toBe('"hi"')
    expect(tokens[0]).toEqual({ kind: "keyword", text: "fn" })
  })

  it("keeps what comes before the first token, and an empty line empty", () => {
    expect(monacoLine("  x", [{ offset: 2, type: "identifier" }])).toEqual([
      { kind: "text", text: "  " },
      { kind: "text", text: "x" },
    ])
    expect(monacoLine("", [{ offset: 0, type: "" }])).toEqual([])
  })
})

describe("monacoKind", () => {
  it("draws Monarch's token types in the kinds the theme colors", () => {
    expect(monacoKind("comment.doc.java")).toBe("comment")
    expect(monacoKind("keyword.flow.python")).toBe("keyword")
    expect(monacoKind("type.identifier.go")).toBe("flag")
    expect(monacoKind("attribute.value.html")).toBe("string")
    expect(monacoKind("attribute.name.html")).toBe("flag")
    expect(monacoKind("delimiter.curly.css")).toBe("operator")
    expect(monacoKind("identifier.rust")).toBe("text")
    expect(monacoKind("constructor")).toBe("text")
  })
})
