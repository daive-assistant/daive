import { assert, describe, it } from "@effect/vitest"
import {
  listingOf,
  projectPaths,
  rankPaths,
  splitQuery,
  startsLike,
} from "../../../../src/server/sessions/domain/pathCompletion.ts"

describe("splitQuery", () => {
  it("cuts after the last slash", () => {
    assert.deepStrictEqual(splitQuery(""), { folder: "", name: "" })
    assert.deepStrictEqual(splitQuery("comp"), { folder: "", name: "comp" })
    assert.deepStrictEqual(splitQuery("src/co"), { folder: "src/", name: "co" })
    assert.deepStrictEqual(splitQuery("../../"), { folder: "../../", name: "" })
    assert.deepStrictEqual(splitQuery("/etc/ho"), { folder: "/etc/", name: "ho" })
  })
})

describe("startsLike", () => {
  it("ignores case and accents, and hides dot files until a dot is typed", () => {
    assert.isTrue(startsLike("Café.md", "cafe"))
    assert.isTrue(startsLike("README.md", "read"))
    assert.isFalse(startsLike(".env", ""))
    assert.isTrue(startsLike(".env", "."))
    assert.isFalse(startsLike("src", "x"))
  })
})

describe("listingOf", () => {
  const entries = [
    { name: "b.ts", folder: false },
    { name: "a", folder: true },
    { name: ".git", folder: true },
    { name: "A.md", folder: false },
    { name: "c", folder: true },
  ]

  it("keeps the names that start like the query, folders first, under the folder typed", () => {
    assert.deepStrictEqual(listingOf("../", "", entries, 10), [
      { path: "../a", kind: "folder" },
      { path: "../c", kind: "folder" },
      { path: "../A.md", kind: "file" },
      { path: "../b.ts", kind: "file" },
    ])
    assert.deepStrictEqual(listingOf("", "a", entries, 10), [
      { path: "a", kind: "folder" },
      { path: "A.md", kind: "file" },
    ])
  })

  it("offers the parent folder once a dot is typed", () => {
    assert.deepStrictEqual(listingOf("../", "..", entries, 10), [{ path: "../..", kind: "folder" }])
    assert.deepStrictEqual(listingOf("", ".", entries, 2), [
      { path: "..", kind: "folder" },
      { path: ".git", kind: "folder" },
    ])
  })
})

describe("projectPaths", () => {
  it("adds each folder of the files once", () => {
    assert.deepStrictEqual(projectPaths(["a/b/c.ts", "a/b/d.ts", "e.ts"]), [
      { path: "a/b", kind: "folder" },
      { path: "a", kind: "folder" },
      { path: "a/b/c.ts", kind: "file" },
      { path: "a/b/d.ts", kind: "file" },
      { path: "e.ts", kind: "file" },
    ])
  })
})

describe("rankPaths", () => {
  const paths = projectPaths([
    "apps/web/src/Composer.tsx",
    "apps/web/src/composer/model.ts",
    "packages/components/src/index.ts",
    "docs/compose.md",
    ".github/compose.yml",
  ])

  it("ranks a whole name, then a name's start, then within a name, then within a path", () => {
    assert.deepStrictEqual(
      rankPaths(paths, "composer", 10).map((one) => one.path),
      ["apps/web/src/composer", "apps/web/src/Composer.tsx", "apps/web/src/composer/model.ts"],
    )
    assert.deepStrictEqual(
      rankPaths(paths, "compo", 3).map((one) => one.path),
      ["docs/compose.md", "packages/components", "apps/web/src/composer"],
    )
  })

  it("matches letters in order last, and hidden paths only for a query with a dot", () => {
    assert.deepStrictEqual(
      rankPaths(paths, "pcsi", 10).map((one) => one.path),
      ["packages/components/src/index.ts"],
    )
    assert.deepStrictEqual(
      rankPaths(paths, ".gith", 10).map((one) => one.path),
      [".github", ".github/compose.yml"],
    )
  })
})
