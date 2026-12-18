import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "@effect/vitest"

const ROOT = fileURLToPath(new URL("../..", import.meta.url))
const PAGE = "website/src/content/docs/docs/guides/remote-plugin.mdx"
const PLUGIN = "examples/remote/plugins/incidents"

/** The blocks of the page titled with a file of the repository, by that file. */
const blocks = (): ReadonlyMap<string, string> => {
  const page = readFileSync(join(ROOT, PAGE), "utf8")
  const found = new Map<string, string>()
  for (const [, path, body] of page.matchAll(/^```\w+ title="([^"]+)"\n([\s\S]*?)^```$/gm)) {
    if (path !== undefined && body !== undefined) found.set(path, body)
  }
  return found
}

/** The files of the plugin the page shows: its manifest, its sources and its tests. */
const pluginFiles = (folder: string): ReadonlyArray<string> =>
  readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return pluginFiles(path)
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : []
  })

describe("the page « Write a plugin for a remote service »", () => {
  it("shows the example's files as they are", () => {
    const shown = blocks()
    assert.isAbove(shown.size, 0)
    for (const [path, body] of shown) {
      assert.strictEqual(
        body,
        readFileSync(join(ROOT, path), "utf8"),
        `${path} as the page shows it`,
      )
    }
  })

  it("shows every source of the plugin, and its manifest", () => {
    const shown = new Set(blocks().keys())
    const files = [
      `${PLUGIN}/daive-plugin.json`,
      ...pluginFiles(`${PLUGIN}/src`),
      ...pluginFiles(`${PLUGIN}/test`),
    ]
    for (const file of files) {
      assert.isTrue(shown.has(relative(ROOT, join(ROOT, file))), `${file} is on the page`)
    }
  })

  it("holds the plugin in the 450 lines it says, its manifest included", () => {
    const page = readFileSync(join(ROOT, PAGE), "utf8")
    assert.include(page, "Nine files, 450 lines.")
    const shown = [...blocks()].filter(([path]) => path.startsWith(`${PLUGIN}/`))
    assert.strictEqual(shown.length, 9, "the nine files of the plugin")
    const lines = shown.reduce((sum, [, body]) => sum + body.split("\n").length - 1, 0)
    assert.isAtMost(lines, 450, `${lines} lines`)
  })
})
