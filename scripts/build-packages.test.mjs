import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { workspaceFolders } from "./build-packages.mjs"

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
