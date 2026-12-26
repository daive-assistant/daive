import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "vitest"
import { CALLS } from "../src/server/domain/calls.ts"

/**
 * The doors of the scripts plugin, read from its sources: each thing a script could do harm
 * through is done in one file, so that its guard cannot be walked around by a second way in. A
 * new use elsewhere fails here, and is then either moved behind the door or argued for.
 */

const SRC = fileURLToPath(new URL("../src", import.meta.url))

const filesIn = (folder: string): ReadonlyArray<string> =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(join(folder, entry.name))
      : /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")
        ? [join(folder, entry.name)]
        : [],
  )

/** The code of a file: its comments taken out, so that prose about a door is not a use of it. */
const codeOf = (file: string): string =>
  readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1")

const SERVER = filesIn(join(SRC, "server"))
const name = (file: string) => relative(SRC, file)

/** The server's files whose code matches `pattern`. */
const using = (pattern: RegExp, files: ReadonlyArray<string> = SERVER): ReadonlyArray<string> =>
  files
    .filter((file) => pattern.test(codeOf(file)))
    .map(name)
    .toSorted()

const count = (file: string, pattern: RegExp): number =>
  (codeOf(join(SRC, file)).match(pattern) ?? []).length

describe("the doors of the scripts plugin", () => {
  it("reads sources that are there", () => {
    assert.isAbove(SERVER.length, 10)
    for (const file of [
      "server/application/childRun.ts",
      "server/application/ScriptCalls.ts",
      "server/application/Approvals.ts",
      "server/application/scriptKind.ts",
      "server/application/Asks.ts",
      "server/index.ts",
    ]) {
      assert.include(SERVER.map(name), file)
    }
  })

  it("starts a process in one file, which the runner alone calls", () => {
    assert.deepStrictEqual(using(/ChildProcess\.make\(/), ["server/application/childRun.ts"])
    assert.deepStrictEqual(using(/\brunChild\(/), ["server/application/ScriptRunner.ts"])
    assert.deepStrictEqual(using(/^import .*"node:child_process"/m), [])
    // The runner is executed in one file, called by the kind and by a step's code, each after its
    // guard: the same table (`admissionOf`).
    assert.deepStrictEqual(using(/\.execute\(/), ["server/application/execution.ts"])
    assert.deepStrictEqual(using(/\bmakeExecution\b/), [
      "server/application/StepCode.ts",
      "server/application/execution.ts",
      "server/application/scriptKind.ts",
    ])
    for (const file of ["StepCode.ts", "scriptKind.ts"]) {
      assert.strictEqual(count(`server/application/${file}`, /\badmissionOf\(/g), 1)
    }
  })

  it("calls a plugin's function through the run's scope, in one file", () => {
    // `.call(` is also how the runner hands a script's call to `ScriptCalls`.
    assert.deepStrictEqual(using(/\.call\(/), [
      "server/application/ScriptCalls.ts",
      "server/application/ScriptRunner.ts",
    ])
    assert.deepStrictEqual(using(/\bscope\s*\.call\(/), ["server/application/ScriptCalls.ts"])
    assert.strictEqual(count("server/application/ScriptCalls.ts", /\.call\(/g), 1)
    assert.strictEqual(count("server/application/ScriptRunner.ts", /\bexecution\.call\(/g), 1)
    assert.strictEqual(count("server/application/ScriptRunner.ts", /\.call\(/g), 1)
    // Approved beforehand in that one call, for the writes the kind handed over with the run.
    const calls = codeOf(join(SRC, "server/application/ScriptCalls.ts"))
    assert.match(calls, /\(calling\.writes\.has\(args\.id\) \? \{ approved: true \} : \{\}\)/)
    assert.deepStrictEqual(calls.match(/approv\w*/gi), ["approved"])
    assert.deepStrictEqual(using(/approved: true/), ["server/application/ScriptCalls.ts"])
    // What was judged is what is handed over: the kind opens the calls, with the admission's writes.
    // A step's code declares none: its every write asks.
    assert.deepStrictEqual(using(/\bcalls\.open\(/), [
      "server/application/StepCode.ts",
      "server/application/scriptKind.ts",
    ])
    assert.strictEqual(count("server/application/StepCode.ts", /calls\.open\(/g), 1)
    assert.strictEqual(count("server/application/StepCode.ts", /writes: \[\],/g), 1)
    assert.match(
      codeOf(join(SRC, "server/application/scriptKind.ts")),
      /const \{ script, fingerprints, variables, writes \} = yield\* admitted\(scope\)/,
    )
    assert.strictEqual(
      count(
        "server/application/scriptKind.ts",
        /calls\.open\(scope, \{\s*script: script\.name,\s*writes,\s*secrets: secretUseOf\(script\.name, script\.file, digestOfFingerprints\(fingerprints\)\),\s*state: dry \? "copy" : "own",\s*\}\)/g,
      ),
      1,
    )
    // A test of what the editor shows is approved by nothing: its every write asks, its state is
    // a copy of the script's.
    assert.strictEqual(
      count(
        "server/application/scriptKind.ts",
        /calls\.open\(scope, \{\s*script: owner,\s*writes: \[\],\s*secrets: secretUseOf\([^;]*?\),\s*trial: true,\s*example: test\.target,\s*state: "copy",\s*\}\)/g,
      ),
      1,
    )
    assert.strictEqual(count("server/application/scriptKind.ts", /calls\.open\(/g), 2)
    // A request with a secret leaves by the run's scope too, for what the folder judged declares.
    assert.deepStrictEqual(using(/\bscope\s*\.fetch\(/), ["server/application/ScriptCalls.ts"])
    assert.strictEqual(count("server/application/StepCode.ts", /secrets: null,/g), 1)
    // It offers none itself, and shows no preview of its own for one.
    assert.deepStrictEqual(using(/registerOperation|registerFunction|\.confirm\(/), [
      "server/application/StepCode.ts",
      "server/application/scriptKind.ts",
    ])
    assert.deepStrictEqual(using(/registerOperation|registerFunction/), [])
  })

  it("writes the approvals in one service, called by a save and by the kind alone", () => {
    // The file's name and its spec stay between the domain and the service.
    assert.deepStrictEqual(using(/APPROVALS_FILE|APPROVALS_SPEC/), [
      "server/application/Approvals.ts",
      "server/domain/approvals.ts",
    ])
    // Beside the server, the file is named where it is declared and by the sandbox's seed alone.
    const others = filesIn(SRC).filter((file) => !SERVER.includes(file))
    assert.deepStrictEqual(using(/APPROVALS_FILE/, others), [
      "sandbox/index.ts",
      "shared/folderDigest.ts",
    ])
    assert.deepStrictEqual(using(/\bwithApproval\b/), [
      "server/application/Approvals.ts",
      "server/domain/approvals.ts",
    ])
    // Who holds the service: the kind, a step's code (its own launch, or my yes), the save that
    // approves, the RPC handlers, and what only asks it whether a script is approved: what other
    // plugins read my scripts with, what judges a script with its variables, and Settings ›
    // Permissions. Never what answers a script's calls.
    assert.deepStrictEqual(using(/\bApprovals\b/), [
      "server/application/Approvals.ts",
      "server/application/MyScripts.ts",
      "server/application/StepCode.ts",
      "server/application/approvedSave.ts",
      "server/application/permissions.ts",
      "server/application/scriptKind.ts",
      "server/application/variables.ts",
      "server/index.ts",
    ])
    assert.deepStrictEqual(using(/\.approve\(/), [
      "server/application/StepCode.ts",
      "server/application/approvedSave.ts",
      "server/application/scriptKind.ts",
    ])
    // The kind approves twice: my own launch, and my yes on the card of a script not as approved.
    assert.strictEqual(count("server/application/scriptKind.ts", /\.approve\(/g), 2)
    // A save approves once, for the three that are my gesture: SaveScript, the first save of a
    // draft, and a change on Settings › Permissions, which only the RPC of that page reaches.
    assert.strictEqual(count("server/application/approvedSave.ts", /\.approve\(/g), 1)
    assert.deepStrictEqual(using(/\bmakeApprovedSave\b/), [
      "server/application/approvedSave.ts",
      "server/application/permissions.ts",
      "server/index.ts",
    ])
    assert.strictEqual(count("server/application/permissions.ts", /\bapproved\(/g), 1)
    const handlers = codeOf(join(SRC, "server/index.ts"))
    assert.deepStrictEqual(
      [...handlers.matchAll(/(\w+): \([^)]*\) =>\s+approved\(/g)].map((one) => one[1]),
      ["SaveScript", "SaveScriptDraft"],
    )
    assert.strictEqual((handlers.match(/\bapproved\(/g) ?? []).length, 2)
    const mine = codeOf(join(SRC, "server/application/MyScripts.ts"))
    assert.deepStrictEqual([...new Set(mine.match(/\bapprovals\.\w+/g))].toSorted(), [
      "approvals.changes",
    ])
    const judge = codeOf(join(SRC, "server/application/variables.ts"))
    assert.deepStrictEqual(
      [...new Set(judge.match(/\bapprovals\.\w+/g))],
      ["approvals.isApprovedAs"],
    )
    assert.deepStrictEqual([...new Set(mine.match(/\bscripts\.\w+/g))], [])
    // It is all Scripts gives out.
    assert.match(
      handlers,
      /layer: Layer\.mergeAll\(\s*Handlers,\s*Kind,\s*AuthorTools,\s*Craft,\s*ScriptPermissions,\s*MyScripts\.layer,\s*ScriptFolders\.layer,\s*StepCode\.layer,\s*\)\.pipe\(\s*Layer\.provide\(Internal\)/,
    )
    // What gives my scripts to Dave gives out nothing, and gets no more than what is given out.
    assert.match(
      handlers,
      /const Craft = ScriptCraft\.pipe\(\s*Layer\.provide\(Layer\.mergeAll\(MyScripts\.layer, ScriptFolders\.layer\)\),?\s*\)/,
    )
    assert.notMatch(
      codeOf(join(SRC, "server/application/craft.ts")),
      /\.approve\(|admissionOf|execute\(/,
    )
    // A script another plugin puts among mine is approved by nothing, and started by nothing.
    const folders = codeOf(join(SRC, "server/application/ScriptFolders.ts"))
    assert.notMatch(folders, /\bapprovals?\b|\.approve|admissionOf|execute\(/i)
    // What answers a script's calls never reaches them (its one `approved` is told above).
    assert.notMatch(codeOf(join(SRC, "server/application/ScriptCalls.ts")), /approv(?!ed: true)/i)
    assert.notMatch(codeOf(join(SRC, "server/application/Asks.ts")), /approv/i)
  })

  it("keeps files of its own in two places only: the approvals and a script's state", () => {
    assert.deepStrictEqual(using(/\bPluginFiles\b/), [
      "server/application/Approvals.ts",
      "server/application/ScriptCalls.ts",
    ])
    assert.match(
      codeOf(join(SRC, "server/application/ScriptCalls.ts")),
      /\.file\(stateFileOf\(script\), STATE_SPEC\)/,
    )
    assert.strictEqual(count("server/application/ScriptCalls.ts", /\.file\(/g), 1)
  })

  it("opens a session and launches a run through the run's scope alone", () => {
    assert.deepStrictEqual(using(/\.openSession\(/), ["server/application/Asks.ts"])
    assert.deepStrictEqual(using(/sessions\.(create|close)\(/), [])
    // The Author's conversations follow a script I rename, as a draft's follow its first save.
    assert.deepStrictEqual(using(/\bown\.relocate\(/), ["server/application/Author.ts"])
    assert.deepStrictEqual(using(/children\s*\.launch\(|\.children$/m), [
      "server/application/ScriptCalls.ts",
    ])
    assert.deepStrictEqual(using(/\bTriggers\b|\bRules\b|\bEvents\b/), [])
  })

  it("reads no secret, and no setting but how its own Author's sessions open", () => {
    assert.deepStrictEqual(using(/\.secret\(|Redacted\.value/), [])
    assert.deepStrictEqual(using(/PluginSettings/), ["server/application/Author.ts"])
  })

  it("never imports the runtime: it mirrors the names of its calls", () => {
    assert.deepStrictEqual(using(/from\s+"[^"]*runtime\/[^"]*"/), [])
    const runtime = ["core.ts", "functions.ts"]
      .map((file) => readFileSync(join(SRC, "runtime", file), "utf8"))
      .join("\n")
    const sent = new Set([
      ...[...runtime.matchAll(/\bcore\("([a-z_]+)"/g)].map((match) => `core.${match[1]}`),
      ...[...runtime.matchAll(/callTool\("(@[a-z]+)"/g)].map((match) => match[1] ?? ""),
    ])
    assert.deepStrictEqual([...sent].toSorted(), Object.values(CALLS).toSorted())
  })
})
