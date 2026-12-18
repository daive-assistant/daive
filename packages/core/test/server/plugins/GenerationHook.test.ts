import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import {
  errorLineOf,
  GENERATION_PARAM,
  inheritedUrl,
} from "../../../src/server/plugins/adapters/GenerationHook.ts"

const FOLDER = "/work/plugins/linear"
const at = (path: string, generation?: number) =>
  `${pathToFileURL(path).href}${generation === undefined ? "" : `?${GENERATION_PARAM}=${generation}`}`

describe("inheritedUrl", () => {
  it("gives a module of the folder the generation of the module that imports it", () => {
    expect(
      inheritedUrl(at(`${FOLDER}/src/server/sync.ts`), at(`${FOLDER}/src/server/index.ts`, 3), [
        FOLDER,
      ]),
    ).toBe(at(`${FOLDER}/src/server/sync.ts`, 3))
  })

  it("keeps the URL as it is for a parent without a generation, or none", () => {
    const url = at(`${FOLDER}/src/server/sync.ts`)
    expect(inheritedUrl(url, at(`${FOLDER}/src/server/index.ts`), [FOLDER])).toBe(url)
    expect(inheritedUrl(url, undefined, [FOLDER])).toBe(url)
  })

  it("keeps the identity of what lies in another folder, or in node_modules", () => {
    const parent = at(`${FOLDER}/src/server/index.ts`, 2)
    for (const url of [
      at("/work/packages/sdk/src/server/index.ts"),
      at(`${FOLDER}/node_modules/some/index.js`),
      "node:path",
    ]) {
      expect(inheritedUrl(url, parent, [FOLDER, "/work/plugins/other"])).toBe(url)
    }
    // From one plugin's folder to another's: never.
    const other = at("/work/plugins/other/src/server/index.ts")
    expect(inheritedUrl(other, parent, [FOLDER, "/work/plugins/other"])).toBe(other)
  })

  it("keeps the query a URL already has", () => {
    expect(
      inheritedUrl(`${at(`${FOLDER}/src/data.json`)}?raw=1`, at(`${FOLDER}/src/index.ts`, 4), [
        FOLDER,
      ]),
    ).toBe(`${at(`${FOLDER}/src/data.json`)}?raw=1&${GENERATION_PARAM}=4`)
  })
})

describe("errorLineOf", () => {
  it("says the message and the first place of the stack inside the folder", () => {
    const error = new SyntaxError("Unexpected token")
    error.stack = [
      "SyntaxError: Unexpected token",
      "    at compile (node:internal/modules/esm/translators:1:1)",
      `    at ${pathToFileURL(`${FOLDER}/src/server/sync.ts`).href}?${GENERATION_PARAM}=2:88:3`,
      `    at ${FOLDER}/src/server/index.ts:4:1`,
    ].join("\n")
    expect(errorLineOf(error, FOLDER)).toBe("SyntaxError: Unexpected token (src/server/sync.ts:88)")
  })

  it("reads a plain path as Node gives it for a syntax error", () => {
    const error = new SyntaxError("Expression expected")
    error.stack = `${FOLDER}/src/server/sync.ts:12\nexport const a = 1 +\n\nSyntaxError: Expression expected`
    expect(errorLineOf(error, FOLDER)).toBe(
      "SyntaxError: Expression expected (src/server/sync.ts:12)",
    )
  })

  it("says the message alone when no place is inside the folder", () => {
    const error = new Error("boom\nsecond line")
    error.stack = "Error: boom\n    at /elsewhere/index.ts:1:1"
    expect(errorLineOf(error, FOLDER)).toBe("boom")
    expect(errorLineOf("plain", FOLDER)).toBe("plain")
  })
})

/**
 * The real trial: Node itself, with the hook installed, on a plugin's folder whose files change
 * between two imports. What Daive's reload stands on: `module.registerHooks` with type stripping
 * and a query on a `.ts` URL.
 */
describe("the hook in a real Node", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "daive-generation-")))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it("imports a changed file again under a new generation, and keeps the old one whole", () => {
    const plugin = join(root, "plugin")
    mkdirSync(join(plugin, "src"), { recursive: true })
    const hook = new URL("../../../src/server/plugins/adapters/GenerationHook.ts", import.meta.url)
      .href
    writeFileSync(
      join(plugin, "src", "index.ts"),
      [
        'import { value } from "./value.ts"',
        "export const read = (): string => value",
        'export const late = (): Promise<{ readonly value: string }> => import("./value.ts")',
      ].join("\n"),
    )
    const value = join(plugin, "src", "value.ts")
    const runner = join(root, "runner.ts")
    writeFileSync(
      runner,
      `
import { writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { errorLineOf, GENERATION_PARAM, installGenerationHook } from ${JSON.stringify(hook)}
const plugin = ${JSON.stringify(plugin)}
const value = ${JSON.stringify(value)}
installGenerationHook([plugin])
const entry = pathToFileURL(plugin + "/src/index.ts").href
const at = (generation: number) => entry + "?" + GENERATION_PARAM + "=" + generation
const said: Record<string, unknown> = {}
writeFileSync(value, 'export const value: string = "one"')
const first = await import(entry)
said.first = first.read()
writeFileSync(value, 'export const value: string = "two"')
const second = await import(at(1))
said.second = second.read()
said.firstStill = first.read()
said.lateOld = (await first.late()).value
said.lateNew = (await second.late()).value
const failing = async (generation: number, text: string) => {
  writeFileSync(value, text)
  try {
    await import(at(generation))
    return "loaded"
  } catch (error) {
    return errorLineOf(error, plugin)
  }
}
said.syntax = await failing(2, 'export const value: string = "three" +')
said.stripping = await failing(3, 'enum Kind { A }\\nexport const value: string = "x"')
said.missing = await failing(4, 'export const other: string = "x"')
console.log(JSON.stringify(said))
`,
    )
    const output = execFileSync(process.execPath, [runner], { encoding: "utf8" })
    const said = JSON.parse(output.trim().split("\n").at(-1) ?? "{}")
    expect(said).toMatchObject({
      first: "one",
      second: "two",
      firstStill: "one",
      lateOld: "one",
      lateNew: "two",
    })
    expect(said.syntax).toMatch(/^SyntaxError: .+ \(src\/value\.ts:1\)$/)
    expect(said.stripping).toMatch(/^SyntaxError: .*enum.* \(src\/value\.ts:1\)$/)
    expect(said.missing).toMatch(
      /^SyntaxError: The requested module '\.\/value\.ts' does not provide an export named 'value' \(src\/index\.ts:1\)$/,
    )
  })
})
