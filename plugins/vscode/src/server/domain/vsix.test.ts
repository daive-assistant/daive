import { inflateRawSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import { companionPackageOf } from "./manifest.ts"
import { vsixOf } from "./vsix.ts"

/** A zip reader of 30 lines: the central directory, then each entry from its local header. */
const readZip = (zip: Uint8Array): ReadonlyMap<string, string> => {
  const bytes = Buffer.from(zip)
  let end = bytes.length - 22
  while (bytes.readUInt32LE(end) !== 0x06054b50) end--
  const entries = new Map<string, string>()
  let at = bytes.readUInt32LE(end + 16)
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50)
    const method = bytes.readUInt16LE(at + 10)
    const size = bytes.readUInt32LE(at + 20)
    const nameLength = bytes.readUInt16LE(at + 28)
    const skip = nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString("utf8")
    const offset = bytes.readUInt32LE(at + 42)
    expect(bytes.readUInt32LE(offset)).toBe(0x04034b50)
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28)
    const data = bytes.subarray(start, start + size)
    entries.set(name, (method === 8 ? inflateRawSync(data) : data).toString("utf8"))
    at += 46 + skip
  }
  return entries
}

const WORDS = {
  description: "Opens lines.",
  "command.mention": "Add these lines",
  "command.back": "Back",
  "command.why": "Why",
  "command.show": "Show",
  "command.change": "Change",
  "command.ask": "Ask",
}

describe("the package of the extension", () => {
  it("is a zip VS Code reads: its manifests, and the extension's files under extension/", () => {
    const { files, hash } = companionPackageOf({ main: "export const activate = () => {}" }, WORDS)
    const read = readZip(vsixOf(files))
    expect([...read.keys()].sort()).toEqual(
      [
        "[Content_Types].xml",
        "extension.vsixmanifest",
        "extension/extension.cjs",
        "extension/main.js",
        "extension/package.json",
        "extension/package.nls.json",
        "extension/words.json",
      ].sort(),
    )
    expect(read.get("extension/main.js")).toBe("export const activate = () => {}")
    const manifest = JSON.parse(read.get("extension/package.json") ?? "{}")
    expect(manifest.daive.hash).toBe(hash)
    expect(manifest.main).toBe("./extension.cjs")
    expect(read.get("extension.vsixmanifest")).toContain('Id="daive-companion"')
    expect(read.get("[Content_Types].xml")).toContain('Extension=".cjs"')
    expect(JSON.parse(read.get("extension/package.nls.json") ?? "{}")).toEqual(WORDS)
  })

  it("has the same bytes for the same files, and a hash that changes with its content", () => {
    const one = companionPackageOf({ main: "a" }, WORDS)
    expect(vsixOf(one.files)).toEqual(vsixOf(companionPackageOf({ main: "a" }, WORDS).files))
    expect(one.hash).toMatch(/^[0-9a-f]{12}$/)
    expect(companionPackageOf({ main: "b" }, WORDS).hash).not.toBe(one.hash)
    expect(companionPackageOf({ main: "a" }, { ...WORDS, description: "Other" }).hash).not.toBe(
      one.hash,
    )
  })
})
