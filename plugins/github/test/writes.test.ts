import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"
import { type GitHubWrite, requestOf } from "../src/server/domain/writes.ts"

/**
 * One door to write on GitHub: `rest.write` and `graphql.mutate` (the SDK's clients, made by the
 * adapter and sent once, as their own tests prove) are called by `reader.write` only, which
 * `GitHub.write` alone calls, marked as Daive's own. That one is called by the plugin's writes, and
 * by my two gestures on an issue. What it can send is the closed list of `domain/writes.ts`: a
 * method and a path each, and one mutation. Every other write is made by `writeFunction`, which
 * declares it a write and checks that writes are on, before its card and when it runs; none is
 * tried again. A new write is a decision, never a line slipped in elsewhere.
 *
 * Judged on the code, its comments left out: every mention of the names of those doors wherever it
 * is (a call, a destructuring, an alias, an import), and every way to send a request that is not one
 * of the SDK's clients the adapter makes.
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

/** The writes GitHub may get from Daive over REST: method and path under `/repos/:owner/:repo`. */
const CLOSED = [
  "POST /pulls/:number/reviews",
  "POST /issues/:number/comments",
  "POST /pulls/:number/comments/:comment/replies",
  "POST /issues/:number/labels",
  "DELETE /issues/:number/labels/:label",
  "POST /pulls/:number/requested_reviewers",
  "POST /issues/:number/assignees",
  "PATCH /pulls/:number",
  "PATCH /issues/:number",
  "POST /actions/runs/:run/rerun-failed-jobs",
  "PATCH /issues/:number",
]

/** The routes a source declares: each `method: "…", path: "…"` of its code. */
const routesOf = (source: Source): ReadonlyArray<string> =>
  [...source.code.matchAll(/method:\s*"([A-Z]+)",\s*path:\s*"([^"]*)"/g)].map(
    ([, method, path]) => `${method} ${path}`,
  )

/** The write functions, by the module that makes them, with how many each makes. */
const WRITERS = { "application/functions.ts": 10, "application/review.ts": 2 }

describe("the plugin's writes to GitHub", () => {
  it("are judged on the code: no comment or sentence counts, every way of naming does", () => {
    const files = [
      planted("comment.ts", "// rest.write(x)\n/* reader.write() */ ok()"),
      planted("sentence.ts", 'fail("The token may not write on GitHub.")'),
      planted("alias.ts", "const { write: send } = rest\nsend(a)"),
      planted("indexed.ts", 'rest["write"](a)'),
      // A template literal whose expression calls it: `to ${rest.write(a)} write`.
      planted("template.ts", "const u = `to $" + "{rest.write(a)} write`"),
    ]
    expect(occurrences(files, WRITE)).toEqual({ "alias.ts": 1, "indexed.ts": 1, "template.ts": 1 })
  })

  it("name the doors only on the way: the reader, GitHub, and the writes", () => {
    expect(Object.keys(occurrences(SOURCES, WRITE)).sort()).toEqual([
      "application/functions.ts",
      "application/github.ts",
      "application/reader.ts",
      "application/review.ts",
      "application/writes.ts",
    ])
    // The clients' doors: named once each, by the reader's.
    expect(occurrences(SOURCES, /\brest\s*\.\s*write\b/)).toEqual({ "application/reader.ts": 1 })
    expect(occurrences(SOURCES, /\bmutate\b/)).toEqual({ "application/reader.ts": 1 })
    // What it sends is a request of the closed list, and nothing else.
    expect(codeAt("application/reader.ts")).toMatch(
      /const sent = requestOf\(ref, what\)\s*return sent\._tag === "Rest"\s*\? rest\.write\(connection, sent\.method, sent\.path, sent\.body, answer\)\s*: graphql\.mutate\(connection, sent\.request, answer\)/,
    )
    // The reader's: called once, by GitHub's, marked as Daive's own around it.
    expect(occurrences(SOURCES, /\breader\s*\.\s*write\b/)).toEqual({ "application/github.ts": 1 })
    expect(codeAt("application/github.ts")).toMatch(
      /\.writing\(\s*subject\.kind,\s*subject\.id,\s*reader\.write\(/,
    )
    // GitHub's: called by the writes, and once in its own module, for my gestures on an issue.
    expect(Object.keys(occurrences(SOURCES, /\bgithub\s*\.\s*write\b/)).sort()).toEqual(
      Object.keys(WRITERS).sort(),
    )
    expect(occurrences(SOURCES, /\byield\* write\(/, "code")).toEqual({
      "application/github.ts": 1,
    })
  })

  it("are the closed list of domain/writes.ts, and one mutation", () => {
    const declared = SOURCES.filter((one) => routesOf(one).length > 0)
    expect(declared.map((one) => one.path)).toEqual(["domain/writes.ts"])
    expect([...routesOf(declared[0] as Source)].sort()).toEqual([...CLOSED].sort())
    // A method that writes: named in the list, nowhere else.
    expect(occurrences(SOURCES, /["'](POST|PUT|PATCH|DELETE)["']/, "code")).toEqual({
      "domain/writes.ts": CLOSED.length,
    })
    expect(occurrences(SOURCES, /\bmutation\b/, "code")).toEqual({ "domain/queries.ts": 1 })
    expect(codeAt("domain/queries.ts")).toMatch(/mutation ResolveReviewThread\b/)
  })

  it("send only the fields of their own: nothing merges, creates, or closes a pull request", () => {
    const ref = { repository: "acme/api", number: 42 }
    const sent = (what: GitHubWrite) => {
      const request = requestOf(ref, what)
      return request._tag === "Rest"
        ? [request.method, request.path, request.body]
        : [request.request.operation, request.request.variables]
    }
    const base = "/repos/acme/api"
    const body = "Ok."
    expect(
      sent({
        _tag: "Review",
        event: null,
        sha: "abc",
        body: "",
        comments: [{ path: "a", line: 1, body }],
      }),
    ).toEqual([
      "POST",
      `${base}/pulls/42/reviews`,
      { commit_id: "abc", comments: [{ path: "a", line: 1, side: "RIGHT", body }] },
    ])
    expect(sent({ _tag: "SetDescription", of: "pull_request", description: body })).toEqual([
      "PATCH",
      `${base}/pulls/42`,
      { body },
    ])
    expect(sent({ _tag: "SetDescription", of: "issue", description: body })).toEqual([
      "PATCH",
      `${base}/issues/42`,
      { body },
    ])
    expect(sent({ _tag: "SetIssueState", to: "not_planned" })).toEqual([
      "PATCH",
      `${base}/issues/42`,
      { state: "closed", state_reason: "not_planned" },
    ])
    expect(sent({ _tag: "Resolve", thread: "T" })).toEqual([
      "ResolveReviewThread",
      { threadId: "T" },
    ])
    // A name fills one segment of its path, whatever is in it.
    expect(sent({ _tag: "RemoveLabel", label: "../../merge" })).toEqual([
      "DELETE",
      `${base}/issues/42/labels/..%2F..%2Fmerge`,
      {},
    ])
  })

  it("are each made by writeFunction, which declares a write and checks that writes are on", () => {
    // The one `effect: "write"`: the helper's.
    expect(occurrences(SOURCES, /\beffect:\s*"write"/, "code")).toEqual({
      "application/writes.ts": 1,
    })
    expect(occurrences(SOURCES, /\bwriteFunction(<\w+>)?\s*\(/, "code")).toEqual(WRITERS)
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

  it("close an issue on my gesture alone: no function nor operation does, and never a pull request", () => {
    expect(occurrences(SOURCES, /"SetIssueState"/, "code")).toEqual({
      "application/github.ts": 1,
      "domain/writes.ts": 2,
    })
    // From the page's call to GitHub: what the model and my code are given never names it.
    expect(Object.keys(occurrences(SOURCES, /\bsetIssueState\b/)).sort()).toEqual([
      "application/github.ts",
      "index.ts",
    ])
    const github = codeAt("application/github.ts")
    const gesture = github.slice(github.indexOf("const setIssueState ="))
    expect(gesture).toMatch(/^[^}]*\{\s*const now = yield\* issueToWrite\(id\)/)
    const check = github.slice(github.indexOf("const issueToWrite ="))
    expect(check.slice(0, check.indexOf("const writeOnIssue"))).toMatch(
      /allowWrites[\s\S]*idNow\(id\)[\s\S]*now\._tag !== "Issue"/,
    )
  })

  it("are never tried again", () => {
    // The clients try a read again, never a write (their tests, in the SDK): nothing here does.
    for (const path of [
      "adapters/github.ts",
      "application/reader.ts",
      "application/writes.ts",
      "application/functions.ts",
      "application/review.ts",
      "application/github.ts",
      "domain/writes.ts",
    ]) {
      expect(codeAt(path), path).not.toMatch(/\bretry|\brepeat\b|\bSchedule\b/)
    }
  })

  it("send requests through the SDK's clients alone, which the adapter makes once", () => {
    expect(occurrences(SOURCES, /\bHttpClientRequest\b/)).toEqual({})
    expect(occurrences(SOURCES, /\bmake(Remote|GraphQL)Client\b/)).toEqual({
      "adapters/github.ts": 4,
    })
    expect(
      occurrences(
        SOURCES,
        /\bfetch\s*\(|["']node:(https?|http2|net|tls|dgram)["']|["'](undici|axios|got)["']/,
        "code",
      ),
    ).toEqual({})
  })
})
