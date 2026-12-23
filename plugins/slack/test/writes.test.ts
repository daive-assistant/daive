import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"
import { requestOf } from "../src/server/domain/writes.ts"

/**
 * One door to write to Slack: the client's `sendOnce` (sent once, never tried again) is called by
 * the writer alone (`application/writer.ts`), once, inside `source.writing` so that what is heard
 * next is Daive's own. What it can send is the closed list of `domain/writes.ts`: one method,
 * `chat.postMessage`, and six fields. The writer is called by my gesture (`replies.ts`: `SendReply`)
 * and by `post_reply`, which `writeFunction` makes: it declares it a write and checks that writing is
 * on, before its card and when it runs. A new write is a decision, never a line slipped in elsewhere.
 *
 * Judged on the code, its comments left out: every mention of the name of the door (`sendOnce`)
 * wherever it is (a call, a destructuring, an alias, an import), and every way to send a request
 * that is not the adapters'.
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

/** The name of the door, whatever reaches it: `.sendOnce(`, `{ sendOnce }`, `["sendOnce"]`. */
const DOOR = /\bsendOnce\b/

/** A method of Slack that changes something there, as the code may name it. */
const WRITING =
  /["'`][a-z]+(\.[a-zA-Z]+)*\.(post\w*|update|delete\w*|add|remove|upload\w*|create|archive|unarchive|invite|join|kick|leave|rename|set\w*|mark|schedule\w*|end|close|complete\w*|meMessage|share\w*|unfurl|publish|push|trigger\w*)["'`]/

describe("the plugin's write to Slack", () => {
  it("is judged on the code: no comment or sentence counts, every way of naming does", () => {
    const files = [
      planted("comment.ts", "// web.sendOnce(x)\n/* web.sendOnce() */ ok()"),
      planted("sentence.ts", 'fail("A reply is never sendOnce twice.")'),
      planted("alias.ts", "const { sendOnce: post } = web\npost(a)"),
      planted("spaced.ts", "web . sendOnce\n(a)"),
      planted("indexed.ts", 'web["sendOnce"](a)'),
      planted("template.ts", "const u = `to $" + "{web.sendOnce(a)} x`"),
    ]
    expect(occurrences(files, DOOR)).toEqual({
      "alias.ts": 1,
      "spaced.ts": 1,
      "indexed.ts": 1,
      "template.ts": 1,
    })
  })

  it("has one door, on its way: the adapter that makes it, the writer that calls it once", () => {
    expect(occurrences(SOURCES, DOOR)).toEqual({
      // Its type, and what it is.
      "adapters/web.ts": 2,
      "application/writer.ts": 1,
    })
    expect(codeAt("application/writer.ts")).toMatch(
      /live\.source\.writing\(\s*THREAD,\s*id,\s*web\.sendOnce\(slack, requestOf\(/,
    )
    // The writer is called by my gesture, and by the one write function; nothing else reaches it.
    expect(occurrences(SOURCES, /\bwriter\s*\.\s*reply\b/)).toEqual({
      "application/replies.ts": 2,
      "application/writes.ts": 1,
    })
    expect(occurrences(SOURCES, /\bmakeWriter\s*\(/)).toEqual({ "index.ts": 1 })
    expect(occurrences(SOURCES, /\breplies\s*\.\s*send\b/)).toEqual({ "index.ts": 1 })
    expect(codeAt("index.ts")).toMatch(/SendReply: replies\.send,/)
  })

  it("has one route, and the fields of it", () => {
    expect(requestOf({ channel: "C1", thread: "1.000100", text: "<!here> & all" })).toEqual({
      method: "chat.postMessage",
      params: {
        channel: "C1",
        thread_ts: "1.000100",
        text: "&lt;!here&gt; &amp; all",
        parse: "none",
        unfurl_links: false,
        unfurl_media: false,
      },
    })
    expect(occurrences(SOURCES, /chat\.postMessage/, "code")).toEqual({ "domain/writes.ts": 1 })
    expect(occurrences(SOURCES, /\bPOST_MESSAGE\b/)).toEqual({ "domain/writes.ts": 3 })
    // No other method that changes something is named anywhere, and one that is would be seen.
    expect(occurrences(SOURCES, WRITING, "code")).toEqual({ "domain/writes.ts": 1 })
    const slipped = planted(
      "slipped.ts",
      'read(c, "reactions.add", {}); read(c, "chat.delete", {})',
    )
    expect(occurrences([slipped], WRITING, "code")).toEqual({ "slipped.ts": 2 })
  })

  it("is made by writeFunction, which declares a write and checks twice that it may", () => {
    expect(occurrences(SOURCES, /\beffect:\s*"write"/, "code")).toEqual({
      "application/writes.ts": 1,
    })
    expect(occurrences(SOURCES, /\bwriteFunction\s*\(/, "code")).toEqual({
      "application/writes.ts": 1,
    })
    const helper = codeAt("application/writes.ts")
    expect(helper).toMatch(
      /preview: \(_, input\) =>\s*Effect\.gen\(function\* \(\) \{\s*yield\* allowed\b/,
    )
    expect(helper).toMatch(
      /run: \(target, input\) => Effect\.andThen\(allowed, spec\.run\(target, input\)\)/,
    )
    // The door itself looks too, whoever comes: before the thread is read, before Slack says whose
    // the token is, and just before the reply leaves.
    expect(occurrences(SOURCES, /\byield\* gate\b/)).toEqual({ "application/writer.ts": 3 })
    expect(codeAt("application/writer.ts")).toMatch(
      /yield\* checkAccount\(yield\* gate, [^\n]+\)\s*yield\* ready \?\? Effect\.void\s*const slack = yield\* gate/,
    )
    expect(codeAt("application/writer.ts")).toMatch(
      /const slack = yield\* gate\s*const sent = yield\* Effect\.result\(\s*live\.source\.writing\(/,
    )
  })

  it("is never tried again", () => {
    // What the code reaches, not what it says: its refusals tell a model `Do not retry`.
    for (const path of [
      "application/writer.ts",
      "application/writes.ts",
      "application/replies.ts",
      "domain/writes.ts",
    ]) {
      expect(namesAt(path), path).not.toBe("")
      expect(namesAt(path), path).not.toMatch(/\bretry|\brepeat|\bSchedule\b/)
    }
    // A read alone is tried again: the door is the client's `once`, and nothing more.
    const web = codeAt("adapters/web.ts")
    expect(web).toMatch(
      /sendOnce: \(connection, \{ method, params \}, schema\) =>\s*once\(connection, method, posted\(connection, method, params\)\)\.pipe\(/,
    )
    expect(web.slice(web.indexOf("sendOnce: (connection"))).not.toMatch(/retry|repeat|Schedule/)
    expect(web.match(/\bretryRemote\b/g)).toHaveLength(2)
    expect(web).toMatch(/const send = [\s\S]*?\)\.pipe\(\s*retryRemote,/)
  })

  it("leaves by the adapters alone", () => {
    const adapters = /^adapters\//
    const beside = (found: Readonly<Record<string, number>>) =>
      Object.keys(found).filter((path) => !adapters.test(path))
    expect(beside(occurrences(SOURCES, /["']effect\/http["']/, "code"))).toEqual([])
    expect(beside(occurrences(SOURCES, /\bHttpClient(Request)?\b/))).toEqual([])
    expect(
      occurrences(
        SOURCES,
        /\bfetch\s*\(|["']node:(https?|http2|net|tls|dgram)["']|["'](undici|axios|got)["']/,
        "code",
      ),
    ).toEqual({})
  })
})
