import { assert, describe, it } from "@effect/vitest"
import {
  EMPTY_TOPS,
  folderName,
  packageJsonOf,
  pluginFolders,
  workspaceGlobsOf,
  workspacePackageFolders,
  workspaceTops,
  workspaceTopsOf,
} from "./layout.ts"
import { exists, foldersIn, matchesGlob } from "./scan.ts"

describe("workspaceTopsOf", () => {
  it("gives the first folder of each glob of packages, once each, sorted", () => {
    assert.deepStrictEqual(
      workspaceTopsOf(
        [
          "packages:",
          "  - plugins/*",
          "  - packages/*",
          "  - examples/*/plugins/*",
          '  - "examples/*" # the projects',
          "  - './tools/**'",
          "",
          "  # still the list",
          "  - docs",
        ].join("\n"),
      ),
      ["docs", "examples", "packages", "plugins", "tools"],
    )
  })

  it("stops at the end of the list, and counts no glob that leaves packages out", () => {
    assert.deepStrictEqual(
      workspaceTopsOf(
        [
          "packages:",
          "  - packages/*",
          "  - '!packages/old'",
          "  - '!legacy/**'",
          "catalog:",
          "  effect: 4.2.0",
          "allowBuilds:",
          "  - esbuild",
        ].join("\n"),
      ),
      ["packages"],
    )
  })

  it("gives none for a file that lists no package", () => {
    assert.deepStrictEqual(workspaceTopsOf("catalog:\n  effect: 4.2.0\n"), [])
  })
})

describe("workspaceGlobsOf", () => {
  it("gives the globs of the packages list, in order, without ./ nor exclusions", () => {
    assert.deepStrictEqual(
      workspaceGlobsOf(
        "packages:\n  - packages/*\n  - './website'\n  - '!packages/old'\ncatalog:\n  - x",
      ),
      ["packages/*", "website"],
    )
  })
})

describe("the packages of this workspace", () => {
  it("unfold each glob over the folders that hold a package", () => {
    const folders = workspacePackageFolders()
    assert.includeMembers(
      [...folders],
      ["packages/core", "packages/sdk", "examples/hello", "examples/hello/plugins/hello"],
    )
    for (const folder of folders) assert.isDefined(packageJsonOf(folder), folder)
    assert.deepStrictEqual(workspacePackageFolders(["nowhere/*", "nothing"]), [])
  })
})

describe("the tops of this workspace", () => {
  it("are read from pnpm-workspace.yaml, and each is a folder, but those said empty", () => {
    const tops = workspaceTops()
    assert.includeMembers([...tops], ["examples", "packages", "plugins", "website"])
    for (const top of tops) {
      if (EMPTY_TOPS[top] === undefined) assert.isTrue(exists(top), `${top}/ is not there`)
      else assert.deepStrictEqual(foldersIn(top), [], `${top}/ holds a package: remove its mark`)
    }
    for (const top of Object.keys(EMPTY_TOPS)) assert.include(tops, top, `${top}: no top`)
  })
})

describe("the plugins of this repository", () => {
  it("lie where the workspace finds packages, a plugin's folder holding a package", () => {
    const folders = pluginFolders()
    assert.isAbove(folders.length, 0)
    for (const folder of folders) {
      assert.isTrue(
        matchesGlob(folder, "{plugins/*,examples/*/plugins/*}"),
        `${folder}: not where pnpm-workspace.yaml finds a plugin`,
      )
      assert.isDefined(packageJsonOf(folder), `${folder}: no package.json`)
    }
  })

  it("are named by their folder", () => {
    assert.strictEqual(folderName("examples/hello/plugins/hello"), "hello")
    assert.strictEqual(folderName("plugins/todo"), "todo")
  })
})
