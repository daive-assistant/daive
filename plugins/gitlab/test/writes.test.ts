import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * One door to write on GitLab: the REST adapter's `write` is called by `reader.postDiscussion`
 * only, which `GitLab.postDiscussion` alone calls, which only the review calls. A new write is a
 * decision, never a line slipped in elsewhere.
 *
 * Judged on the code, its comments left out: every mention of the names of that door (`write`,
 * `postDiscussion`) wherever it is (a call, a destructuring, an alias, an import), and every way
 * to send a request that is not the adapter's own.
 */

const SERVER = fileURLToPath(new URL("../src/server", import.meta.url))

/** A string that may name a property or a module member: one word. */
const WORD = /^[A-Za-z_$][\w$]*$/

/**
 * `text` without its comments. With `names`, its sentences go too: a string or the text of a
 * template literal that is not one word is emptied, so that what is left names only what the code
 * reaches (`rest.write`, `{ write }`, `rest["write"]`), never what a message says. The expressions
 * inside a template literal are code.
 */
const codeOf = (text: string, names = false): string => {
  let out = ""
  let i = 0
  /** Inside a template literal (`tpl`) or a `${…}` or `{…}` within one (`brace`). */
  const stack: Array<"tpl" | "brace"> = []
  while (i < text.length) {
    const c = text[i] ?? ""
    const next = text[i + 1] ?? ""
    if (stack.at(-1) === "tpl") {
      if (c === "\\") {
        if (!names) out += c + next
        i += 2
      } else if (c === "`") {
        stack.pop()
        out += c
        i += 1
      } else if (c === "$" && next === "{") {
        stack.push("brace")
        out += "${"
        i += 2
      } else {
        if (!names) out += c
        i += 1
      }
      continue
    }
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1
      continue
    }
    if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2)
      i = end === -1 ? text.length : end + 2
      out += " "
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < text.length && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1
      const content = text.slice(i + 1, j)
      out += names && !WORD.test(content) ? `${c}${c}` : text.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (c === "`") stack.push("tpl")
    else if (c === "{" && stack.length > 0) stack.push("brace")
    else if (c === "}" && stack.at(-1) === "brace") stack.pop()
    out += c
    i += 1
  }
  return out
}

interface Source {
  readonly path: string
  /** Its code, comments left out. */
  readonly code: string
  /** Its code without its sentences either: what it names. */
  readonly names: string
}

/** Every source of the server side, tests left out, by its path under `src/server`. */
const sources = (directory: string): ReadonlyArray<Source> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sources(path)
    if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return []
    const text = readFileSync(path, "utf8")
    return [{ path: relative(SERVER, path), code: codeOf(text), names: codeOf(text, true) }]
  })

/** A source made of `text`, to prove what the checks see. */
const planted = (path: string, text: string): Source => ({
  path,
  code: codeOf(text),
  names: codeOf(text, true),
})

/** In `files`, where `pattern` occurs in what `view` keeps, with how many times. */
const occurrences = (
  files: ReadonlyArray<Source>,
  pattern: RegExp,
  view: "code" | "names" = "names",
) =>
  Object.fromEntries(
    files.flatMap((file) => {
      const count = file[view].match(new RegExp(pattern.source, "g"))?.length ?? 0
      return count === 0 ? [] : [[file.path, count]]
    }),
  )

const SOURCES = sources(SERVER)
const codeAt = (path: string) => SOURCES.find((one) => one.path === path)?.code ?? ""

/** The name `write`, whatever reaches it: `.write(`, `{ write }`, `["write"]`, `effect: "write"`. */
const WRITE = /\bwrite\b/
const POST_DISCUSSION = /\bpostDiscussion\b/

describe("the plugin's writes to GitLab", () => {
  it("are judged on the code: no comment or sentence counts, every way of naming does", () => {
    const files = [
      planted("comment.ts", "// rest.write(x)\n/* reader.postDiscussion() */ ok()"),
      planted("sentence.ts", 'fail("The token may not write on GitLab.")'),
      planted("alias.ts", "const { write: send } = rest\nsend(a)"),
      planted("spaced.ts", "rest . write\n(a)"),
      planted("indexed.ts", 'rest["write"](a)'),
      // A template literal whose expression calls it: `to ${rest.write(a)} write`.
      planted("template.ts", "const u = `to $" + "{rest.write(a)} write`"),
      planted("imported.ts", 'import { postDiscussion as p } from "./reader.ts"'),
    ]
    expect(occurrences(files, WRITE)).toEqual({
      "alias.ts": 1,
      "spaced.ts": 1,
      "indexed.ts": 1,
      "template.ts": 1,
    })
    expect(occurrences(files, POST_DISCUSSION)).toEqual({ "imported.ts": 1 })
  })

  it("name the adapter's write in the adapter, once in reader.postDiscussion, and as the review's effect", () => {
    expect(occurrences(SOURCES, WRITE)).toEqual({
      // Declared, typed, defined and returned.
      "adapters/rest.ts": 4,
      // Called once, by postDiscussion.
      "application/reader.ts": 1,
      // `effect: "write"`: the operation's own declaration.
      "application/review.ts": 1,
    })
    const reader = codeAt("application/reader.ts")
    const post = reader.indexOf("const postDiscussion")
    const write = reader.search(/\.\s*write\s*\(/)
    const next = reader.indexOf("\n  const ", post + 1)
    expect(post).toBeGreaterThan(0)
    expect(write).toBeGreaterThan(post)
    expect(next === -1 || write < next).toBe(true)
    expect(codeAt("application/review.ts")).toMatch(/\beffect:\s*"write"/)
  })

  it("are posted by the review alone, through GitLab.postDiscussion", () => {
    expect(occurrences(SOURCES, POST_DISCUSSION)).toEqual({
      // Defined, returned.
      "application/reader.ts": 2,
      // Declared, defined, calling the reader's, returned.
      "application/gitlab.ts": 4,
      // Called once.
      "application/review.ts": 1,
    })
    expect(occurrences(SOURCES, /\breader\s*\.\s*postDiscussion\s*\(/)).toEqual({
      "application/gitlab.ts": 1,
    })
    expect(occurrences(SOURCES, /\bgitlab\s*\.\s*postDiscussion\s*\(/)).toEqual({
      "application/review.ts": 1,
    })
  })

  it("send requests through the adapter alone, whose one request that is not a read is the write", () => {
    // The HTTP client is the adapter's alone, and nothing reaches the network another way.
    expect(Object.keys(occurrences(SOURCES, /\bHttpClient(Request)?\b/))).toEqual([
      "adapters/rest.ts",
    ])
    expect(occurrences(SOURCES, /["']effect\/http["']/, "code")).toEqual({ "adapters/rest.ts": 1 })
    expect(
      occurrences(
        SOURCES,
        /\bfetch\s*\(|["']node:(https?|http2|net|tls|dgram)["']|["'](undici|axios|got)["']/,
        "code",
      ),
    ).toEqual({})
    // Its requests: `get` for the reads, `make(method)` for the write, nothing else.
    expect(
      occurrences(
        SOURCES,
        /\bHttpClientRequest\s*\.\s*(?!get\b|bearerToken\b|bodyJsonUnsafe\b)\w+/,
      ),
    ).toEqual({ "adapters/rest.ts": 1 })
    expect(codeAt("adapters/rest.ts")).toMatch(
      /const write: GitLabRest\["write"\][^;]*HttpClientRequest\.make\(method\)/,
    )
    // A method that writes: named in the write's type and where it is called, nowhere else.
    expect(occurrences(SOURCES, /["'](POST|PUT|PATCH|DELETE)["']/, "code")).toEqual({
      "adapters/rest.ts": 2,
      "application/reader.ts": 1,
    })
  })

  it("are marked as Daive's own, around the one post", () => {
    expect(codeAt("application/gitlab.ts")).toMatch(
      /\.writing\(\s*"merge_request",\s*id,\s*reader\.postDiscussion\(/,
    )
  })
})
