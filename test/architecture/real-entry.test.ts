import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { scannedFolders } from "./imports.rules.ts"
import {
  COMMANDS,
  entriesMainOf,
  entryJudged,
  entryViolations,
  GUARD_TEST,
  JUDGED_CONTEXTS,
  REAL_ADAPTERS,
  REAL_CLAUDE,
  REAL_ENTRY,
  SERVER_SRC,
  unguardedEntry,
} from "./real-entry.rules.ts"
import { sourcesOf } from "./scan.ts"

describe("the real entry is started, never imported", () => {
  const sources = sourcesOf(...scannedFolders())

  it("the entry and the command's table are there, the table naming it (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(entryJudged(sources)), [])
  })

  it("no file imports the entry, names it but the table, nor composes what only it may", () => {
    assert.deepStrictEqual(
      entryViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })

  it("checks its state root before it makes its adapters and composes the app", () => {
    assert.isNull(unguardedEntry(sources))
  })
})

describe("the real entry's rules reject", () => {
  const table = `export const ENTRIES = {\n  main: "../server/main.ts",\n  sandbox: "@daive/sandbox/main",\n}`
  const at = (path: string, text: string) =>
    entryViolations([{ path, text }]).map((v) => `${v.path}:${v.line}`)

  it("an import of the entry, from the server, the command, the sandbox or a plugin", () => {
    assert.deepStrictEqual(at(`${SERVER_SRC}/composition.ts`, `export * from "./main.ts"`), [
      `${SERVER_SRC}/composition.ts:1`,
    ])
    assert.deepStrictEqual(
      at("packages/core/src/cli/launch.ts", `\nconst m = await import("../server/main.ts")`),
      ["packages/core/src/cli/launch.ts:2"],
    )
    assert.deepStrictEqual(
      at("packages/sandbox/src/main.ts", `import "@daive/core/src/server/main.ts"`),
      ["packages/sandbox/src/main.ts:1"],
    )
  })

  it("a file other than the table that names the entry", () => {
    assert.deepStrictEqual(
      at(
        "packages/core/src/cli/launch.ts",
        `const main = new URL("../server/main.ts", import.meta.url)`,
      ),
      ["packages/core/src/cli/launch.ts:1"],
    )
    assert.deepStrictEqual(at(COMMANDS, table), [])
    assert.deepStrictEqual(
      at("packages/core/src/cli/launch.ts", `// "../server/main.ts"\nconst a = 1`),
      [],
    )
  })

  it("the real Claude Code imported but by the real adapters, and those but by the entry", () => {
    const claude = `import { ClaudeCodeSdk } from "../sessions/adapters/ClaudeCodeSdk.ts"`
    assert.deepStrictEqual(at(REAL_ADAPTERS, claude), [])
    assert.deepStrictEqual(at(`${SERVER_SRC}/app/isolatedApp.ts`, claude), [
      `${SERVER_SRC}/app/isolatedApp.ts:1`,
    ])
    // Handed on by an index, the composition or the harness: refused as any import.
    assert.deepStrictEqual(
      at(
        `${SERVER_SRC}/sessions/index.ts`,
        `export { ClaudeCodeSdk } from "./adapters/ClaudeCodeSdk.ts"`,
      ),
      [`${SERVER_SRC}/sessions/index.ts:1`],
    )
    assert.deepStrictEqual(
      at(
        "packages/core/src/testing/index.ts",
        `\nconst m = await import("@daive/core/src/server/sessions/adapters/ClaudeCodeSdk.ts")`,
      ),
      ["packages/core/src/testing/index.ts:2"],
    )
    const adapters = `import { RealAdapters } from "./app/RealAdapters.ts"`
    assert.deepStrictEqual(at(REAL_ENTRY, adapters), [])
    assert.deepStrictEqual(at(`${SERVER_SRC}/composition.ts`, adapters), [
      `${SERVER_SRC}/composition.ts:1`,
    ])
    assert.deepStrictEqual(at(`${SERVER_SRC}/app/index.ts`, `export * from "./RealAdapters.ts"`), [
      `${SERVER_SRC}/app/index.ts:1`,
    ])
    // A test reads what the adapter translates in its own file; only the guard test loads it.
    assert.deepStrictEqual(
      at(
        "packages/core/test/server/sessions/a.test.ts",
        `import { x } from "../../../src/server/sessions/adapters/ClaudeCodeSdk.ts"`,
      ),
      ["packages/core/test/server/sessions/a.test.ts:1"],
    )
    assert.deepStrictEqual(
      at(
        "packages/core/test/server/sessions/a.test.ts",
        `import { x } from "../../../src/server/sessions/adapters/sdkTranslation.ts"`,
      ),
      [],
    )
    assert.deepStrictEqual(
      at(
        GUARD_TEST,
        `import { ClaudeCodeSdk } from "../../../src/server/sessions/adapters/ClaudeCodeSdk.ts"`,
      ),
      [],
    )
    assert.deepStrictEqual(
      at(GUARD_TEST, `import { RealAdapters } from "../../../src/server/app/RealAdapters.ts"`),
      [`${GUARD_TEST}:1`],
    )
    // Nor does a test import the entry, though it may name it as data.
    assert.deepStrictEqual(
      at(
        "packages/core/test/a.test.ts",
        `import "../src/server/main.ts"\nconst m = "../src/server/main.ts"`,
      ),
      ["packages/core/test/a.test.ts:1"],
    )
  })

  it("the real children's environment or mode anywhere but in the real adapters", () => {
    assert.deepStrictEqual(
      at(
        `${SERVER_SRC}/composition.ts`,
        `export { ChildEnvFromProcess } from "./platform/index.ts"`,
      ),
      [`${SERVER_SRC}/composition.ts:1`],
    )
    assert.deepStrictEqual(
      at("packages/core/src/testing/index.ts", `AppInfo.layerFrom({ mode: "production" })`),
      ["packages/core/src/testing/index.ts:1"],
    )
    const real = `Layer.mergeAll(ChildEnvFromProcess, AppInfo.layerFrom({ mode: "production" }))`
    assert.deepStrictEqual(at(REAL_ADAPTERS, real), [])
    assert.deepStrictEqual(at(REAL_ENTRY, real), [`${REAL_ENTRY}:1`, `${REAL_ENTRY}:1`])
    assert.deepStrictEqual(at(`${SERVER_SRC}/app/isolatedApp.ts`, `({ mode: "sandbox" })`), [])
  })

  it("an entry that does not check its state root, or does it too late", () => {
    const entry = (text: string) => unguardedEntry([{ path: REAL_ENTRY, text }])
    const composed = "makeApp({ adapters: RealAdapters(config) })"
    assert.isNull(entry(`yield* checkStateRoot(a, b)\n${composed}`))
    assert.match(entry(composed) ?? "", /does not check its state root/)
    assert.match(entry(`// checkStateRoot(a, b)\n${composed}`) ?? "", /does not check/)
    assert.match(entry(`${composed}\ncheckStateRoot(a, b)`) ?? "", /after makeApp/)
    assert.match(
      entry(`const adapters = RealAdapters(config)\ncheckStateRoot(a, b)\nmakeApp({ adapters })`) ??
        "",
      /after RealAdapters/,
    )
    assert.match(entry("checkStateRoot(a, b)") ?? "", /judges nothing/)
    assert.match(
      entry("checkStateRoot(a, b)\nmakeApp(config)") ?? "",
      /no RealAdapters.*judges nothing/,
    )
    assert.match(unguardedEntry([]) ?? "", /is not there/)
  })

  it("a table that no longer names the entry, or an entry gone", () => {
    assert.strictEqual(entriesMainOf(table), "../server/main.ts")
    assert.isUndefined(entriesMainOf(`export const ENTRIES = { sandbox: "x" }`))
    const judged = idleRules(entryJudged([{ path: COMMANDS, text: table }]))
    assert.isTrue(judged.some((m) => /server\/main\.ts: judged nothing/.test(m)))
    assert.isTrue(judged.some((m) => /composes ChildEnvFromProcess: judged nothing/.test(m)))
    assert.isTrue(judged.some((m) => /ClaudeCodeSdk\.ts: judged nothing/.test(m)))
    assert.isTrue(
      judged.some((m) => /RealAdapters\.ts imports .*ClaudeCodeSdk\.ts: judged nothing/.test(m)),
    )
    // The real adapters there, but no longer importing the real Claude Code.
    const unwired = idleRules(
      entryJudged([
        { path: REAL_ADAPTERS, text: `export const RealAdapters = 1` },
        { path: REAL_CLAUDE, text: "" },
      ]),
    )
    assert.isTrue(unwired.some((m) => /imports .*ClaudeCodeSdk\.ts: judged nothing/.test(m)))
    assert.isTrue(
      unwired.some((m) => /main\.ts imports .*RealAdapters\.ts: judged nothing/.test(m)),
    )
    const unnamed = idleRules(
      entryJudged([
        { path: COMMANDS, text: `export const ENTRIES = { main: "./elsewhere.ts" }` },
        { path: REAL_ENTRY, text: "" },
      ]),
    )
    assert.isTrue(unnamed.some((m) => /names it as ENTRIES\.main: judged nothing/.test(m)))
  })

  it("a context that opens sessions whose folder is no longer scanned", () => {
    const scanned = JUDGED_CONTEXTS.filter((context) => context !== "runs").map((context) => ({
      path: `${SERVER_SRC}/${context}/index.ts`,
      text: "",
    }))
    const judged = idleRules(entryJudged(scanned)).filter((m) => /the sources of /.test(m))
    assert.deepStrictEqual(judged.length, 1)
    assert.match(judged[0] ?? "", /server\/runs\/: judged nothing/)
  })
})
