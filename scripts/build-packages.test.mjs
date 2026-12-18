import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { copyOthers, workspaceFolders } from "./build-packages.mjs"

/** A workspace in a temporary folder: its `pnpm-workspace.yaml`, and a package in each folder named. */
const workspace = (yaml, packages, others = []) => {
  const root = mkdtempSync(join(tmpdir(), "daive-build-packages-"))
  writeFileSync(join(root, "pnpm-workspace.yaml"), yaml)
  for (const folder of packages) {
    mkdirSync(join(root, folder), { recursive: true })
    writeFileSync(join(root, folder, "package.json"), "{}\n")
  }
  for (const folder of others) mkdirSync(join(root, folder), { recursive: true })
  made.push(root)
  return root
}
const made = []
afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true })
})

const relativeTo = (root, folders) => folders.map((folder) => folder.slice(root.length + 1))

describe("workspaceFolders", () => {
  it("unfolds each star over the folders there, takes a plain folder as it is, and leaves out what ! names", () => {
    const root = workspace(
      [
        "packages:",
        "  - packages/*",
        '  - "examples/*"',
        "  - examples/*/plugins/*  # a project's own plugins",
        "",
        "  - website",
        "  - '!packages/left'",
        "",
        "catalog:",
        "  effect: 4.2.0",
      ].join("\n"),
      [
        "packages/core",
        "packages/sdk",
        "packages/left",
        "examples/hello",
        "examples/hello/plugins/hello",
        "website",
      ],
      ["packages/empty", "examples/hello/plugins/node_modules", "examples/bare"],
    )
    expect(relativeTo(root, workspaceFolders(root))).toEqual([
      "examples/hello",
      "examples/hello/plugins/hello",
      "packages/core",
      "packages/sdk",
      "website",
    ])
  })

  it("stops on an entry it cannot read rather than skip it in silence", () => {
    const deep = workspace("packages:\n  - packages/**\n", ["packages/core"])
    expect(() => workspaceFolders(deep)).toThrow(/cannot read the packages entry "packages\/\*\*"/)
    const partial = workspace("packages:\n  - packages/core-*\n", ["packages/core-a"])
    expect(() => workspaceFolders(partial)).toThrow(/packages\/core-\*/)
    const none = workspace("catalog:\n  effect: 4.2.0\n", [])
    expect(() => workspaceFolders(none)).toThrow(/no `packages:` list/)
  })
})

describe("copyOthers", () => {
  it("copies what tsc leaves behind, but no node_modules, at any depth", () => {
    const root = mkdtempSync(join(tmpdir(), "daive-build-packages-"))
    made.push(root)
    const write = (file) => {
      mkdirSync(join(root, file, ".."), { recursive: true })
      writeFileSync(join(root, file), "{}\n")
    }
    write("src/theme.css")
    write("src/node_modules/.vite/x.json")
    write("src/shared/data.json")
    write("src/shared/node_modules/.vite/x.json")
    // What tsc emitted of `src/shared`.
    write("dist/shared/index.js")

    expect(copyOthers(join(root, "src"), join(root, "dist"))).toBe(2)
    expect(existsSync(join(root, "dist/theme.css"))).toBe(true)
    expect(existsSync(join(root, "dist/shared/data.json"))).toBe(true)
    expect(existsSync(join(root, "dist/node_modules"))).toBe(false)
    expect(existsSync(join(root, "dist/shared/node_modules"))).toBe(false)
  })
})
