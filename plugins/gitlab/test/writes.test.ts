import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * One door to write on GitLab: the REST adapter's `write` is called by `reader.write` only, which
 * `GitLab.write` alone calls, marked as Daive's own, which only the plugin's writes call. What it
 * can send is the closed list of `domain/writes.ts`: a method and a path each, nothing else. Every
 * write is made by `writeFunction`, which declares it a write and checks that writes are on, before
 * its card and when it runs; none is tried again. A new write is a decision, never a line slipped
 * in elsewhere.
 *
 * Judged on the code, its comments left out: every mention of the name of that door (`write`)
 * wherever it is (a call, a destructuring, an alias, an import), and every way to send a request
 * that is not the adapter's own.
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

/** The writes GitLab may get from Daive: method and path under `/projects/:project`. */
const CLOSED = [
  "POST /merge_requests/:iid/discussions",
  "POST /merge_requests/:iid/notes",
  "POST /merge_requests/:iid/discussions/:discussion/notes",
  "POST /merge_requests/:iid/draft_notes",
  "PUT /merge_requests/:iid/discussions/:discussion",
  "PUT /merge_requests/:iid",
  "POST /merge_requests/:iid/approve",
  "POST /jobs/:job/play",
]

/** The routes a source declares: each `method: "…", path: "…"` of its code. */
const routesOf = (source: Source): ReadonlyArray<string> =>
  [...source.code.matchAll(/method:\s*"([A-Z]+)",\s*path:\s*"([^"]*)"/g)].map(
    ([, method, path]) => `${method} ${path}`,
  )

/** The routes of `source` that are not of the closed list. */
const outsideOf = (source: Source) => routesOf(source).filter((route) => !CLOSED.includes(route))

/**
 * What, in the list's module, makes a request other than from its route: a `return` of `requestOf`
 * that is not a call of `request`, a `path` set anywhere but by `request` (from `pathOf`, which
 * fills the route's own) and the routes' declarations, or `request` itself made otherwise.
 */
const madeOutsideOf = (source: Source): ReadonlyArray<string> => {
  const code = source.code
  const found: Array<string> = []
  const of = code.slice(code.indexOf("export const requestOf"))
  if ([...of.matchAll(/\breturn\b(?!\s+request\()/g)].length > 0) {
    found.push("a return of requestOf that is not request(…)")
  }
  const paths = [...code.matchAll(/\bpath\b\s*[:,}]/g)].filter(
    (at) =>
      !(
        /^path\s*:\s*(string\b|pathOf\(route, projectId, values\))/.test(code.slice(at.index)) ||
        // A route of the list: `method: "…", path: "…"`.
        (/^path\s*:\s*"/.test(code.slice(at.index)) &&
          /method:\s*"[A-Z]+",\s*$/.test(code.slice(0, at.index)))
      ),
  )
  if (paths.length > 0) found.push("a path set outside request")
  if (
    !/const request = \([^)]*\): WriteRequest => \(\{\s*route,\s*method: WRITE_ROUTES\[route\]\.method,\s*path: pathOf\(route, projectId, values\),\s*body,\s*\}\)/.test(
      code,
    ) ||
    !/`\/projects\/\$\{projectId\}\$\{WRITE_ROUTES\[route\]\.path\.replace\(/.test(code)
  ) {
    found.push("request or pathOf made otherwise")
  }
  return found
}

/** The write functions, by the module that makes them, with how many each makes. */
const WRITERS = { "application/functions.ts": 8, "application/review.ts": 2 }

describe("the plugin's writes to GitLab", () => {
  it("are judged on the code: no comment or sentence counts, every way of naming does", () => {
    const files = [
      planted("comment.ts", "// rest.write(x)\n/* reader.write() */ ok()"),
      planted("sentence.ts", 'fail("The token may not write on GitLab.")'),
      planted("alias.ts", "const { write: send } = rest\nsend(a)"),
      planted("spaced.ts", "rest . write\n(a)"),
      planted("indexed.ts", 'rest["write"](a)'),
      // A template literal whose expression calls it: `to ${rest.write(a)} write`.
      planted("template.ts", "const u = `to $" + "{rest.write(a)} write`"),
      planted("imported.ts", 'import { write as w } from "./reader.ts"'),
    ]
    expect(occurrences(files, WRITE)).toEqual({
      "alias.ts": 1,
      "spaced.ts": 1,
      "indexed.ts": 1,
      "template.ts": 1,
      "imported.ts": 1,
    })
  })

  it("name the door only on its way: the adapter, the reader, GitLab, and the writes", () => {
    expect(Object.keys(occurrences(SOURCES, WRITE)).sort()).toEqual([
      "adapters/rest.ts",
      "application/functions.ts",
      "application/gitlab.ts",
      "application/reader.ts",
      "application/review.ts",
      "application/writes.ts",
    ])
    // The adapter's write: called once, by the reader's.
    expect(occurrences(SOURCES, /\brest\s*\.\s*write\b/)).toEqual({ "application/reader.ts": 1 })
    const reader = codeAt("application/reader.ts")
    const start = reader.indexOf("const write =")
    const end = reader.indexOf("\n  const ", start + 1)
    const call = reader.search(/\brest\s*\.\s*write\s*\(/)
    expect(start).toBeGreaterThan(0)
    expect(call > start && (end === -1 || call < end)).toBe(true)
    // What it sends is a request of the closed list, and nothing else.
    expect(reader.slice(start, end === -1 ? undefined : end)).toMatch(
      /const request = requestOf\(projectId, iid, what\)\s*return rest\.write\(connection, request\.method, request\.path, request\.body, answer\)/,
    )
    // The reader's: called once, by GitLab's, marked as Daive's own around it.
    expect(occurrences(SOURCES, /\breader\s*\.\s*write\b/)).toEqual({ "application/gitlab.ts": 1 })
    expect(codeAt("application/gitlab.ts")).toMatch(
      /\.writing\(\s*"merge_request",\s*id,\s*reader\.write\(/,
    )
    // GitLab's: called by the writes alone.
    expect(Object.keys(occurrences(SOURCES, /\bgitlab\s*\.\s*write\b/)).sort()).toEqual(
      Object.keys(WRITERS).sort(),
    )
  })

  it("are the closed list of domain/writes.ts: a route added there, or a path beside it, is seen", () => {
    const declared = SOURCES.filter((one) => routesOf(one).length > 0)
    expect(declared.map((one) => one.path)).toEqual(["domain/writes.ts"])
    expect([...routesOf(declared[0] as Source)].sort()).toEqual([...CLOSED].sort())
    expect(outsideOf(declared[0] as Source)).toEqual([])
    // A write that merges, planted among them, is outside the list.
    const merge = planted(
      "domain/writes.ts",
      `${(declared[0] as Source).code.replace(
        "export const WRITE_ROUTES = {",
        'export const WRITE_ROUTES = {\n  merge: { method: "PUT", path: "/merge_requests/:iid/merge" },',
      )}`,
    )
    expect(outsideOf(merge)).toEqual(["PUT /merge_requests/:iid/merge"])
    // Each request is made from its route by `request`, its path filled from the route's alone:
    // `requestOf` returns nothing else, and nothing else sets a path.
    expect(madeOutsideOf(declared[0] as Source)).toEqual([])
    // A request whose path is written beside the list, planted in `requestOf`, is seen.
    const beside = planted(
      "domain/writes.ts",
      (declared[0] as Source).code.replace(
        'return request("update", projectId, on, { description: what.description })',
        'return { route: "update", method: WRITE_ROUTES.update.method, path: "/projects/3/merge_requests/7/merge", body: { description: what.description } }',
      ),
    )
    expect(madeOutsideOf(beside)).toEqual([
      "a return of requestOf that is not request(…)",
      "a path set outside request",
    ])
    // A method that writes: named in the adapter's type, in the list and its request's type,
    // nowhere else.
    expect(occurrences(SOURCES, /["'](POST|PUT|PATCH|DELETE)["']/, "code")).toEqual({
      "adapters/rest.ts": 2,
      "domain/writes.ts": CLOSED.length + 2,
    })
  })

  it("are each made by writeFunction, which declares a write and checks that writes are on", () => {
    // The one `effect: "write"`: the helper's.
    expect(occurrences(SOURCES, /\beffect:\s*"write"/, "code")).toEqual({
      "application/writes.ts": 1,
    })
    expect(occurrences(SOURCES, /\bwriteFunction\s*\(/, "code")).toEqual(WRITERS)
    // Before its card and when it runs, before anything else.
    const helper = codeAt("application/writes.ts")
    expect(helper).toMatch(
      /preview: \(row, input\) =>\s*Effect\.gen\(function\* \(\) \{\s*yield\* allowed\b/,
    )
    expect(helper).toMatch(
      /run: \(row, input\) => Effect\.andThen\(allowed, spec\.run\(row, input\)\)/,
    )
    expect(helper).toMatch(/const allowed = Effect\.flatMap\(writesAllowed,/)
  })

  it("are never tried again", () => {
    // The adapter tries a read again, never its write.
    const rest = codeAt("adapters/rest.ts")
    const write = rest.slice(rest.indexOf("const write:"))
    expect(write).not.toMatch(/retry|repeat|Schedule/)
    for (const path of [
      "application/writes.ts",
      "application/functions.ts",
      "application/review.ts",
      "domain/writes.ts",
    ]) {
      expect(codeAt(path), path).not.toMatch(/\bretry|\brepeat|\bSchedule\b/)
    }
    const gitlab = codeAt("application/gitlab.ts")
    const door = gitlab.slice(gitlab.indexOf("const write = Effect.fn"))
    expect(door.slice(0, door.indexOf("\n        })"))).not.toMatch(/retry|repeat|Schedule/)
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
  })
})
