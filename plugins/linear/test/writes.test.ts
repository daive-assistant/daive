import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * One door to write to Linear: the GraphQL client's `mutate` (sent once, never tried again, as the
 * adapter says) is called by the writer alone (`application/writer.ts`), once, inside
 * `synced.writing` so that what the next read finds is Daive's own. What it can send is the closed
 * list of `domain/writes.ts`: four mutations and the fields of each, nothing else. The writer is
 * called by the three RPCs of my gestures (`ApplyIssueChanges`, `AddIssueComment`, `CreateIssue`)
 * and, for an operation or a function, by a write that `writeFunction` makes, which declares it a
 * write and checks that writing is on, before its card and when it runs; none is tried again. A new
 * write is a decision, never a line slipped in elsewhere.
 *
 * Judged on the code, its comments left out: every mention of the name of the door (`mutate`)
 * wherever it is (a call, a destructuring, an alias, an import), and every way to send a request
 * that is not the adapter's.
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
const namesAt = (path: string) => SOURCES.find((one) => one.path === path)?.names ?? ""

/** The name of the door, whatever reaches it: `.mutate(`, `{ mutate }`, `["mutate"]`. */
const MUTATE = /\bmutate\b/

/** The mutations Linear may get from Daive. */
const CLOSED = ["issueUpdate", "commentCreate", "issueCreate", "attachmentLinkURL"]

/** The mutations a source's code declares: each `mutation name(` of its strings. */
const mutationsOf = (source: Source): ReadonlyArray<string> =>
  [...source.code.matchAll(/\bmutation\s+([A-Za-z_]\w*)\s*[({]/g)].map(([, name]) => name ?? "")

/** In the list's module, each mutation's text: its name, and the one field it selects at the top. */
const topFieldsOf = (source: Source): ReadonlyArray<readonly [string, string]> =>
  [
    ...source.code.matchAll(/\bmutation\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*\{\s*([A-Za-z_]\w*)/g),
  ].map(([, name, field]) => [name ?? "", field ?? ""] as const)

/** What, in the list's module, makes a request otherwise than from its mutation's own text. */
const madeOutsideOf = (source: Source): ReadonlyArray<string> => {
  const code = source.code
  const found: Array<string> = []
  const from = code.indexOf("export const requestOf")
  const rest = code.slice(from + 1)
  const to = rest.search(/\n(export )?const /)
  const of = code.slice(from, to === -1 ? undefined : from + 1 + to)
  if ([...of.matchAll(/\breturn\b(?!\s+request\()/g)].length > 0) {
    found.push("a return of requestOf that is not request(…)")
  }
  const queries = [...code.matchAll(/\bquery\s*:/g)].filter(
    (at) =>
      !(
        /^query\s*:\s*WRITE_MUTATIONS\[name\]\.query\b/.test(code.slice(at.index)) ||
        /^query\s*:\s*"mutation /.test(code.slice(at.index))
      ),
  )
  if (queries.length > 0) found.push("a query set outside the list")
  if (!/operation: name,\s*query: WRITE_MUTATIONS\[name\]\.query,/.test(code)) {
    found.push("request made otherwise")
  }
  return found
}

/**
 * The write functions, by the module that makes them, with how many each makes: `post_comment`,
 * `update_issue`, `create_issue`, each calling the writer once.
 */
const WRITERS: Readonly<Record<string, number>> = { "application/operations.ts": 3 }

describe("the plugin's writes to Linear", () => {
  it("are judged on the code: no comment or sentence counts, every way of naming does", () => {
    const files = [
      planted("comment.ts", "// graphql.mutate(x)\n/* client.mutate() */ ok()"),
      planted("sentence.ts", 'fail("Daive may not mutate an issue.")'),
      planted("alias.ts", "const { mutate: send } = graphql\nsend(a)"),
      planted("spaced.ts", "graphql . mutate\n(a)"),
      planted("indexed.ts", 'graphql["mutate"](a)'),
      planted("template.ts", "const u = `to $" + "{graphql.mutate(a)} x`"),
      planted("imported.ts", 'import { mutate as m } from "./graphql.ts"'),
    ]
    expect(occurrences(files, MUTATE)).toEqual({
      "alias.ts": 1,
      "spaced.ts": 1,
      "indexed.ts": 1,
      "template.ts": 1,
      "imported.ts": 1,
    })
  })

  it("name the door only on its way: the adapter that makes it, the writer that calls it", () => {
    expect(Object.keys(occurrences(SOURCES, MUTATE)).sort()).toEqual([
      "adapters/graphql.ts",
      "application/writer.ts",
    ])
    // Called once, by the writer, marked as Daive's own around it, on a request of the list.
    expect(occurrences(SOURCES, /\bgraphql\s*\.\s*mutate\b/)).toEqual({
      "application/writer.ts": 1,
    })
    expect(codeAt("application/writer.ts")).toMatch(
      /\.writing\("issue", id, graphql\.mutate\(c, requestOf\(what\), schema\)\)/,
    )
    // Its `mutate` names nothing else: the one call.
    expect(occurrences(SOURCES, MUTATE)["application/writer.ts"]).toBe(1)
    // The writer's writes: called by the three RPCs, and by the write functions.
    expect(occurrences(SOURCES, /\bwriter\s*\.\s*(apply|comment|create)\b/)).toEqual({
      "index.ts": 3,
      ...WRITERS,
    })
    expect(codeAt("index.ts")).toMatch(/ApplyIssueChanges:[\s\S]*writer\.apply\(/)
    expect(codeAt("index.ts")).toMatch(/AddIssueComment:[\s\S]*writer\.comment\(/)
    expect(codeAt("index.ts")).toMatch(/CreateIssue:[\s\S]*writer\.create\(/)
  })

  it("are the closed list of domain/writes.ts: a mutation added there, or beside it, is seen", () => {
    const declared = SOURCES.filter((one) => mutationsOf(one).length > 0)
    expect(declared.map((one) => one.path)).toEqual(["domain/writes.ts"])
    const list = declared[0] as Source
    expect([...mutationsOf(list)].sort()).toEqual([...CLOSED].sort())
    // Each does what its name says, and nothing more at its top.
    expect(topFieldsOf(list).every(([name, field]) => name === field)).toBe(true)
    // A mutation that deletes, planted among them, is outside the list.
    const deletes = planted(
      "domain/writes.ts",
      list.code.replace(
        "export const WRITE_MUTATIONS = {",
        'export const WRITE_MUTATIONS = {\n  issueDelete: { query: "mutation issueDelete($id: String!) { issueDelete(id: $id) { success } }", fields: [] },',
      ),
    )
    expect(mutationsOf(deletes).filter((name) => !CLOSED.includes(name))).toEqual(["issueDelete"])
    // Each request is made from its mutation by `request`: `requestOf` returns nothing else.
    expect(madeOutsideOf(list)).toEqual([])
    const beside = planted(
      "domain/writes.ts",
      list.code.replace(
        'return request("commentCreate", { issueId: what.issueId, body: what.body })',
        'return { operation: "issueDelete", query: QUERY, variables: { id: what.issueId } }',
      ),
    )
    expect(madeOutsideOf(beside)).toEqual([
      "a return of requestOf that is not request(…)",
      "a query set outside the list",
    ])
  })

  it("are each made by writeFunction, which declares a write and checks that writing is on", () => {
    expect(occurrences(SOURCES, /\beffect:\s*"write"/, "code")).toEqual({
      "application/writes.ts": 1,
    })
    expect(occurrences(SOURCES, /\bwriteFunction\s*(<[^>(]*>)?\s*\(/, "code")).toEqual(WRITERS)
    const helper = codeAt("application/writes.ts")
    expect(helper).toMatch(
      /preview: \(issue, input\) =>\s*Effect\.gen\(function\* \(\) \{\s*yield\* allowed\b/,
    )
    expect(helper).toMatch(
      /run: \(issue, input\) => Effect\.andThen\(allowed, spec\.run\(issue, input\)\)/,
    )
    expect(helper).toMatch(/const allowed = Effect\.flatMap\(writesAllowed,/)
  })

  it("are never tried again", () => {
    // What the code reaches, not what it says: its refusals tell a model `Do not retry`.
    for (const path of ["application/writer.ts", "application/writes.ts", "domain/writes.ts"]) {
      expect(namesAt(path), path).not.toMatch(/\bretry|\brepeat|\bSchedule\b/)
    }
    // The adapter's mutate is its `once`: a read alone is tried again.
    expect(codeAt("adapters/graphql.ts")).toMatch(
      /mutate: \(connection, request, schema\) => run\(connection, request, schema, "once"\)/,
    )
    expect(codeAt("adapters/graphql.ts")).toMatch(
      /tried === "again"\s*\?\s*retryRemote\(once\(connection, request, schema\)\)\s*:\s*once\(connection, request, schema\)/,
    )
  })

  it("send requests through the adapter alone", () => {
    expect(Object.keys(occurrences(SOURCES, /\bHttpClient(Request)?\b/))).toEqual([
      "adapters/graphql.ts",
    ])
    expect(occurrences(SOURCES, /["']effect\/http["']/, "code")).toEqual({
      "adapters/graphql.ts": 1,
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
