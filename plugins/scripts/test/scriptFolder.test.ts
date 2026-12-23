import { isLiteral, isTextKey, needsNoTarget, type Text } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import {
  digestOfFingerprints,
  folderFingerprintsOf,
  sha256,
} from "../src/server/application/folderFiles.ts"
import {
  changedFiles,
  FOREIGN_HASH,
  foreignEntriesOf,
  readScriptJson,
  SCRIPT_SCHEMA_REF,
  scriptJsonOf,
  scriptTsconfigOf,
  tsconfigToWrite,
} from "../src/server/domain/scriptFolder.ts"
import { folderIssues, scriptIssues, unreadableIssues } from "../src/server/domain/scriptIssues.ts"
import { digestOf, fingerprintsOfTexts, isDigested, isNoise } from "../src/shared/folderDigest.ts"
import { emptyScriptFile, type ScriptFile } from "../src/shared/script.ts"

const file: ScriptFile = {
  version: 1,
  title: "Ready",
  description: "Says the branch is ready.",
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "local",
}

const keyOf = (text: Text): string | null => (isTextKey(text) ? text.key : null)

describe("script.json", () => {
  it("reads a script, with every key it holds", () => {
    const read = readScriptJson(JSON.stringify({ ...file, mine: { a: 1 }, $schema: "x" }))
    expect(read._tag).toBe("Read")
    if (read._tag !== "Read") return
    expect(read.file).toEqual(file)
    expect(read.raw.mine).toEqual({ a: 1 })
  })

  it("reads a file of before as it was, and one that needs no workspace, with its example", () => {
    // Without a placement: here, in a workspace asked for at launch, as it always was.
    const before = readScriptJson(JSON.stringify(file))
    expect(before._tag === "Read" && before.file.placement).toBeUndefined()
    expect(before._tag === "Read" && before.file.example).toBeUndefined()
    expect(before._tag === "Read" && needsNoTarget(before.file)).toBe(false)
    const anywhere: ScriptFile = {
      ...file,
      placement: { _tag: "NoWorkspace" },
      example: { since: "7 days", deep: { list: [1, null] } },
    }
    const read = readScriptJson(scriptJsonOf(anywhere))
    expect(read._tag === "Read" && read.file).toEqual(anywhere)
    expect(read._tag === "Read" && needsNoTarget(read.file)).toBe(true)
  })

  it("says why a text is not a script: the parser's words, not an object, not a script", () => {
    const broken = readScriptJson("{ nope")
    expect(broken._tag === "Unreadable" && isLiteral(broken.reason)).toBe(true)
    for (const text of ["[]", "3", "null"]) {
      const read = readScriptJson(text)
      expect(read._tag === "Unreadable" ? keyOf(read.reason) : null).toBe(
        "scripts.issue.fileNotObject",
      )
    }
    const other = readScriptJson(JSON.stringify({ version: 2, description: "x" }))
    expect(other._tag).toBe("Unreadable")
  })

  it("writes the schema first, the known keys in order, then the person's keys as written", () => {
    const text = scriptJsonOf(file, { mine: [1, 2], description: "old", version: 1 })
    expect(text.endsWith("}\n")).toBe(true)
    const parsed = JSON.parse(text) as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual([
      "$schema",
      "version",
      "title",
      "description",
      "inputs",
      "outputs",
      "bindings",
      "effects",
      "mine",
    ])
    expect(parsed.$schema).toBe(SCRIPT_SCHEMA_REF)
    expect(parsed.description).toBe(file.description)
    expect(parsed.mine).toEqual([1, 2])
  })

  it("keeps a schema the person named, and reads back what it wrote", () => {
    const text = scriptJsonOf(file, { $schema: "https://example.test/s.json" })
    expect((JSON.parse(text) as Record<string, unknown>).$schema).toBe(
      "https://example.test/s.json",
    )
    const read = readScriptJson(text)
    expect(read._tag === "Read" ? read.file : null).toEqual(file)
  })
})

describe("a script's tsconfig.json", () => {
  it("is one committed line that extends the script's own file of .types", () => {
    expect(scriptTsconfigOf("ready")).toBe('{"extends":"../.types/ready.json"}\n')
  })

  it("is written when missing, pointed again after a rename, and the person's left alone", () => {
    expect(tsconfigToWrite("ready", null)).toBe(scriptTsconfigOf("ready"))
    expect(tsconfigToWrite("ready", scriptTsconfigOf("ready"))).toBeNull()
    expect(tsconfigToWrite("ready", scriptTsconfigOf("old"))).toBe(scriptTsconfigOf("ready"))
    const withMore = JSON.stringify({ extends: "../.types/old.json", compilerOptions: { a: 1 } })
    expect(JSON.parse(tsconfigToWrite("ready", withMore) ?? "null")).toEqual({
      extends: "../.types/ready.json",
      compilerOptions: { a: 1 },
    })
    expect(tsconfigToWrite("ready", '{"extends":"../../tsconfig.json"}')).toBeNull()
    expect(tsconfigToWrite("ready", "{ broken")).toBeNull()
    expect(tsconfigToWrite("ready", "[]")).toBeNull()
  })
})

describe("the digest of a script's folder", () => {
  it("counts every file, dot files included, but a save's temporary file and the root's tsconfig.json", () => {
    expect(isDigested("script.ts", true)).toBe(true)
    expect(isDigested("lib", true)).toBe(true)
    expect(isDigested("tsconfig.json", false)).toBe(true)
    expect(isDigested("tsconfig.json", true)).toBe(false)
    expect(isDigested(".impl.ts", false)).toBe(true)
    expect(isDigested(".script.ts.1734000000000.tmp", true)).toBe(false)
    expect(isDigested(".impl.ts.tmp", true)).toBe(true)
  })

  it("leaves out what a system or an editor leaves, at any depth, and no other hidden file", () => {
    for (const noise of [
      ".DS_Store",
      "Thumbs.db",
      "desktop.ini",
      ".vscode",
      ".idea",
      ".script.ts.swp",
      ".script.ts.swo",
      "script.ts~",
      "#script.ts#",
      ".#script.ts",
    ]) {
      expect(isNoise(noise), noise).toBe(true)
      expect(isDigested(noise, true), noise).toBe(false)
      expect(isDigested(noise, false), noise).toBe(false)
    }
    // A hidden file a script may read, or one that only looks like noise, still counts.
    for (const kept of [".env", ".data.json", ".gitignore", "swp", "notes.swp", "a#b", "#tag"]) {
      expect(isNoise(kept), kept).toBe(false)
      expect(isDigested(kept, true), kept).toBe(true)
    }
  })

  it("names its links and folders of packages, which keep it from running", () => {
    const fingerprints = [
      { path: "lib/", hash: FOREIGN_HASH.link },
      { path: "lib2/node_modules/", hash: FOREIGN_HASH.packages },
      { path: "node_modules/", hash: FOREIGN_HASH.packages },
      { path: "script.ts", hash: "1" },
    ]
    const found = foreignEntriesOf(fingerprints)
    expect(found).toEqual({ links: ["lib/"], packages: ["lib2/node_modules/", "node_modules/"] })
    expect(
      folderIssues({ hasProgram: true, ...found }).map((issue) => [issue.at, issue.code]),
    ).toEqual([
      ["code", "scripts.issue.link"],
      ["code", "scripts.issue.packages"],
      ["code", "scripts.issue.packages"],
    ])
  })

  it("names the files that changed, came or went, by path", () => {
    const before = [
      { path: "lib/a.ts", hash: "1" },
      { path: "script.json", hash: "2" },
      { path: "script.ts", hash: "3" },
    ]
    const after = [
      { path: "lib/b.ts", hash: "4" },
      { path: "script.json", hash: "2" },
      { path: "script.ts", hash: "5" },
    ]
    expect(changedFiles(before, after)).toEqual(["lib/a.ts", "lib/b.ts", "script.ts"])
    expect(changedFiles(after, after)).toEqual([])
  })
})

describe("the issues of a script", () => {
  it("adds a missing program to what script.json says wrong, by field", () => {
    expect(scriptIssues("ready", file, { hasProgram: true })).toEqual([])
    const issues = scriptIssues("Ready!", { ...file, description: " " }, { hasProgram: false })
    expect(issues.map((issue) => issue.at)).toEqual(["name", "description", "code"])
    expect(folderIssues({ hasProgram: false }).map((issue) => issue.code)).toEqual([
      "scripts.issue.noProgram",
    ])
  })

  it("says why a script.json cannot be read, on the field file", () => {
    const issues = unreadableIssues({ literal: "Unexpected token" }, { hasProgram: true })
    expect(issues.map((issue) => [issue.at, issue.code])).toEqual([
      ["file", "scripts.issue.fileUnreadable"],
    ])
    expect(scriptIssues("ready", emptyScriptFile(), { hasProgram: true }).length).toBe(1)
  })
})

describe("a folder read from the disk and the same folder written from memory", () => {
  it.effect(
    "have the same fingerprints and the same digest: what the sandbox seeds is approved",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "scripts-folder-" })
        const files: Record<string, string> = {
          "script.json": "{}\n",
          "script.ts": "export default () => 1\n",
          "tsconfig.json": "{}\n",
          "lib.ts": "export const l = 1\n",
          "lib/a.ts": "export const a = 1\n",
          "lib/.data.json": "[]\n",
          "lib/deep/b.ts": "export const b = 1\n",
          ".DS_Store": "\0",
          ".vscode/settings.json": "{}\n",
          "script.ts~": "old\n",
        }
        for (const [file, text] of Object.entries(files)) {
          yield* fs.makeDirectory(path.dirname(path.join(dir, file)), { recursive: true })
          yield* fs.writeFileString(path.join(dir, file), text)
        }
        const read = yield* folderFingerprintsOf(fs, path, dir)
        const written = fingerprintsOfTexts(files, sha256)
        expect(read).toEqual(written)
        expect(read.map((one) => one.path)).toEqual([
          "lib/.data.json",
          "lib/a.ts",
          "lib/deep/b.ts",
          "lib.ts",
          "script.json",
          "script.ts",
        ])
        expect(digestOfFingerprints(read)).toBe(digestOf(written, sha256))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
