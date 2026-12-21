import { DEFAULT_RADAR_IGNORE, exactIgnorePattern } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { globRegExp, ignoreOf } from "../../../src/server/radar/domain/ignore.ts"

describe("the paths the radar ignores", () => {
  it("ignores the defaults at any depth, the top included", () => {
    const ignored = ignoreOf(DEFAULT_RADAR_IGNORE)
    expect(ignored("pnpm-lock.yaml")).toBe(true)
    expect(ignored("apps/web/pnpm-lock.yaml")).toBe(true)
    expect(ignored("CHANGELOG.md")).toBe(true)
    expect(ignored("src/__snapshots__/a.test.ts.snap")).toBe(true)
    expect(ignored("dist/app.min.js")).toBe(true)
    expect(ignored("bun.lockb")).toBe(true)
    expect(ignored("src/index.ts")).toBe(false)
  })

  it("reads *, ** and ? apart", () => {
    expect(globRegExp("src/*.ts").test("src/a.ts")).toBe(true)
    expect(globRegExp("src/*.ts").test("src/x/a.ts")).toBe(false)
    expect(globRegExp("src/**").test("src/x/a.ts")).toBe(true)
    expect(globRegExp("src/**/a.ts").test("src/a.ts")).toBe(true)
    expect(globRegExp("a?.ts").test("ab.ts")).toBe(true)
    expect(globRegExp("a?.ts").test("a/.ts")).toBe(false)
  })

  it("takes every other character as itself, and \\ protects the next", () => {
    expect(globRegExp("src/routes/[id].tsx").test("src/routes/[id].tsx")).toBe(true)
    expect(globRegExp("src/routes/[id].tsx").test("src/routes/i.tsx")).toBe(false)
    expect(globRegExp("a\\*b").test("a*b")).toBe(true)
    expect(globRegExp("a\\*b").test("axb")).toBe(false)
    expect(globRegExp("a+(b)").test("a+(b)")).toBe(true)
  })

  it("gives a default back with !, the last pattern deciding", () => {
    const ignored = ignoreOf([...DEFAULT_RADAR_IGNORE, "!**/CHANGELOG.md", "docs/**"])
    expect(ignored("CHANGELOG.md")).toBe(false)
    expect(ignored("docs/a.md")).toBe(true)
    expect(ignored("pnpm-lock.yaml")).toBe(true)
  })

  it("protects a path to match it alone", () => {
    const pattern = exactIgnorePattern("src/a*?.ts")
    expect(ignoreOf([pattern])("src/a*?.ts")).toBe(true)
    expect(ignoreOf([pattern])("src/abc.ts")).toBe(false)
  })
})
