import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * One door to write on GitLab: the REST adapter's `write` is called by `reader.postDiscussion`
 * only, which `GitLab.postDiscussion` alone calls, which only the review calls. A new write is a
 * decision, never a line slipped in elsewhere.
 */

const SERVER = fileURLToPath(new URL("../src/server", import.meta.url))

/** Every source of the server side, tests left out, by its path under `src/server`. */
const sources = (directory: string): ReadonlyArray<{ path: string; text: string }> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sources(path)
    if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return []
    return [{ path: relative(SERVER, path), text: readFileSync(path, "utf8") }]
  })

/** The files where `pattern` occurs, with how many times. */
const callsOf = (pattern: RegExp) =>
  Object.fromEntries(
    sources(SERVER).flatMap(({ path, text }) => {
      const count = text.match(new RegExp(pattern, "g"))?.length ?? 0
      return count === 0 ? [] : [[path, count]]
    }),
  )

describe("the plugin's writes to GitLab", () => {
  it("go through the REST adapter's write from reader.postDiscussion only", () => {
    expect(callsOf(/\.write\(/)).toEqual({ "application/reader.ts": 1 })
    const reader = readFileSync(join(SERVER, "application/reader.ts"), "utf8")
    const post = reader.indexOf("const postDiscussion")
    const write = reader.indexOf(".write(")
    const next = reader.indexOf("\n  const ", post + 1)
    expect(post).toBeGreaterThan(0)
    expect(write).toBeGreaterThan(post)
    expect(next === -1 || write < next).toBe(true)
  })

  it("are posted by the review alone, through GitLab.postDiscussion", () => {
    expect(callsOf(/reader\s*\.postDiscussion\(/)).toEqual({ "application/gitlab.ts": 1 })
    expect(callsOf(/\.postDiscussion\(/)).toEqual({
      "application/gitlab.ts": 1,
      "application/review.ts": 1,
    })
  })

  it("are marked as Daive's own, around the one post", () => {
    const gitlab = readFileSync(join(SERVER, "application/gitlab.ts"), "utf8")
    expect(gitlab).toMatch(/\.writing\(\s*"merge_request",\s*id,\s*reader\.postDiscussion\(/)
  })
})
