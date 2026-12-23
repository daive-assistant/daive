import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import {
  type LabelledRef,
  literal,
  type OutputSpec,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { isTextKey } from "@daive/sdk/i18n"
import { ChildEnv, Redactor } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Fiber, FileSystem, Layer, Path, Ref, type Scope } from "effect"
import { ToolSocketLive, toolAskOf } from "../src/server/adapters/ToolSocket.ts"
import { folderFingerprintsOf } from "../src/server/application/folderFiles.ts"
import {
  type ScriptCall,
  type ScriptExecution,
  type ScriptFailed,
  ScriptRunner,
} from "../src/server/application/ScriptRunner.ts"
import {
  harnessAnswerOf,
  isolatedScriptEnvOf,
  mapStrings,
  scriptEnvOf,
  stringsIn,
} from "../src/server/domain/harness.ts"
import { keepTail, LOG_CUT, linesOf, splitLines } from "../src/server/domain/log.ts"
import { modulesOf, runtimeModulesOf } from "../src/server/domain/modules.ts"
import type { ToolAsk } from "../src/server/ports/ToolServer.ts"
import type { FileFingerprint } from "../src/shared/folderDigest.ts"
import { SCRIPT_LIMITS, SCRIPT_PROGRAM } from "../src/shared/script.ts"

/** A variable of the server's own environment: no script may see it. */
const LEAK = "SCRIPTS_RUNNER_TEST_SERVER_ONLY"
process.env[LEAK] = "server-only-value"

/** What Node and the system add to a process's environment by themselves. */
const ADDED_BY_RUNTIME = new Set(["PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"])

/** A value of the test's vault: the test's `Redactor` scrubs it. */
const SECRET = "vault-value-0123456789"
const MARK = "•••"

/** The `DAIVE_*` variables and `TERM`: what a script gets beyond the allow-list. */
const SCRIPT_VARIABLES = [
  "TERM",
  "DAIVE_RUN_ID",
  "DAIVE_WORKSPACE_DIR",
  "DAIVE_CHECKOUT_DIR",
  "DAIVE_INPUT",
  "DAIVE_TOOLS",
  "DAIVE_CONTEXT",
]

/** A script: its default export, `body` inside it. */
const exported = (body: string, imports = "") =>
  `${imports}export default async function (input: any, daive: any) {\n${body}\n}\n`

/** A script that starts a child of its own, writes its pid, and waits for 30 s. */
const HANG = exported(
  `  const child = spawn("sleep", ["30"], { stdio: "ignore" })
  writeFileSync("pid", String(child.pid))
  console.log("tools=" + process.env.DAIVE_TOOLS)
  await new Promise((resolve) => setTimeout(resolve, 30_000))`,
  `import { spawn } from "node:child_process"\nimport { writeFileSync } from "node:fs"\n`,
)

const output = (name: string, type: OutputSpec["type"], required?: boolean): OutputSpec => ({
  name,
  type,
  label: literal(name),
  description: name,
  ...(required === undefined ? {} : { required }),
})

const OUTPUTS: ReadonlyArray<OutputSpec> = [
  output("count", "number"),
  output("done", "boolean", false),
]

const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

/** A `ChildEnv` whose allow-list is `base`. */
const childEnvOf = (base: Readonly<Record<string, string>>) =>
  Layer.succeed(
    ChildEnv,
    ChildEnv.of({
      base,
      forClaudeCode: base,
      forGit: base,
      forScript: (extra) => ({ ...base, ...extra }),
    }),
  )

/** A `Redactor` whose vault holds `SECRET`. */
const RedactorOfTest = Layer.succeed(
  Redactor,
  Redactor.of({ scrub: (text) => Effect.succeed(text.replaceAll(SECRET, MARK)) }),
)

type Needs = ScriptRunner | FileSystem.FileSystem | Path.Path | Scope.Scope

/** The runner on an allow-list that knows nothing of the person, in a fresh temporary folder. */
const withRunner = <A, E>(
  test: (folder: string) => Effect.Effect<A, E, Needs>,
  base?: (folder: string) => Readonly<Record<string, string>>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-runner-" })
    const allowed = base?.(folder) ?? {
      PATH: "/usr/bin:/bin",
      HOME: join(folder, "user-home"),
      LANG: "C",
    }
    return yield* test(folder).pipe(
      Effect.provide(
        ScriptRunner.layer.pipe(
          Layer.provideMerge(Layer.mergeAll(childEnvOf(allowed), RedactorOfTest, ToolSocketLive)),
        ),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

interface RunOptions {
  readonly outputs?: ReadonlyArray<OutputSpec>
  readonly inputs?: Readonly<Record<string, Value>>
  readonly timeout?: number
  readonly call?: ScriptCall
  readonly modules?: Readonly<Record<string, string>>
  readonly variables?: ScriptExecution["variables"]
  readonly isolated?: boolean
  readonly target?: LabelledRef | null
  /** Other files of the script's folder, by path from it, written before it is approved. */
  readonly beside?: Readonly<Record<string, string>>
  /** The files approved; the folder as written by default. */
  readonly files?: ReadonlyArray<FileFingerprint>
  /** Seconds, by the wall clock: its ceiling, the default one without it. */
  readonly ceiling?: number
  /** Where its packages are found from: the folder itself without it. */
  readonly packagesFrom?: string
}

/** A call nothing answers. */
const noCall: ScriptCall = (ask) => Effect.fail(`${ask.tool} is not answered in this test.`)

/** The execution of `code` as `script.ts` in `folder`, its log in `log`. */
const executionOf = (
  folder: string,
  code: string,
  log: Ref.Ref<ReadonlyArray<string>>,
  options: RunOptions = {},
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const scriptFolder = path.join(folder, "script")
    yield* fs.makeDirectory(scriptFolder, { recursive: true })
    yield* fs.writeFileString(path.join(scriptFolder, SCRIPT_PROGRAM), code)
    for (const [file, text] of Object.entries(options.beside ?? {})) {
      yield* fs.makeDirectory(path.dirname(path.join(scriptFolder, file)), { recursive: true })
      yield* fs.writeFileString(path.join(scriptFolder, file), text)
    }
    const files = options.files ?? (yield* folderFingerprintsOf(fs, path, scriptFolder))
    const cwd = path.join(folder, "checkout")
    yield* fs.makeDirectory(cwd, { recursive: true })
    const execution: ScriptExecution = {
      name: "test-script",
      file: {
        outputs: options.outputs ?? OUTPUTS,
        ...(options.isolated === undefined ? {} : { isolated: options.isolated }),
      },
      folder: scriptFolder,
      files,
      cwd,
      place: { runId: "run-1", workspaceDir: cwd, checkoutDir: cwd },
      inputs: options.inputs ?? {},
      target: options.target ?? null,
      modules: options.modules ?? {},
      variables: options.variables ?? [],
      call: options.call ?? noCall,
      onLog: (line) => Ref.update(log, (held) => [...held, line]),
      timeout: options.timeout ?? 20,
      ...(options.ceiling === undefined ? {} : { ceiling: options.ceiling }),
      ...(options.packagesFrom === undefined ? {} : { packagesFrom: options.packagesFrom }),
    }
    return { execution, cwd }
  })

/** Runs `code` as `script.ts` in `folder`; gives its exit and its log, line by line. */
const run = (folder: string, code: string, options: RunOptions = {}) =>
  Effect.gen(function* () {
    const runner = yield* ScriptRunner
    const log = yield* Ref.make<ReadonlyArray<string>>([])
    const { execution, cwd } = yield* executionOf(folder, code, log, options)
    const exit = yield* runner.execute(execution).pipe(Effect.exit)
    const lines = yield* Ref.get(log)
    return { exit, lines, log: lines.join("\n"), cwd }
  })

const failureOf = <A>(exit: Exit.Exit<A, ScriptFailed>): ScriptFailed => {
  if (Exit.isSuccess(exit)) throw new Error("the script succeeded")
  const error = Exit.findErrorOption(exit)
  if (error._tag === "None") throw new Error(`the script died: ${String(exit.cause)}`)
  return error.value
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Waits until `ready` holds, 10 s at most. */
const until = (ready: Effect.Effect<boolean>) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 100; tries++) {
      if (yield* ready) return
      yield* Effect.sleep("100 millis")
    }
    throw new Error("waited 10 s in vain")
  })

describe("the runner's pure parts", () => {
  it("finds the runtime's modules beside the server, under the running file's extension", () => {
    assert.deepStrictEqual(
      runtimeModulesOf("file:///repo/plugins/scripts/src/server/application/ScriptRunner.ts"),
      {
        core: "file:///repo/plugins/scripts/src/runtime/core.ts",
        "@functions": "file:///repo/plugins/scripts/src/runtime/functions.ts",
      },
    )
    const packed = "file:///p/node_modules/@daive/plugin-scripts/dist"
    assert.deepStrictEqual(runtimeModulesOf(`${packed}/server/application/ScriptRunner.js`), {
      core: `${packed}/runtime/core.js`,
      "@functions": `${packed}/runtime/functions.js`,
    })
  })

  it("gives the modules by id, daive:core always the runtime's", () => {
    assert.deepStrictEqual(
      modulesOf(
        { core: "file:///core.ts" },
        { actions: "/m/actions.ts", core: "/m/fake.ts" },
        (file) => `file://${file}`,
      ),
      { actions: "file:///m/actions.ts", core: "file:///core.ts" },
    )
  })

  it("reads the harness's answer", () => {
    assert.deepStrictEqual(harnessAnswerOf(""), { _tag: "None" })
    assert.deepStrictEqual(harnessAnswerOf("{"), { _tag: "Unreadable" })
    assert.deepStrictEqual(harnessAnswerOf('{"ok":true}'), {
      _tag: "Answered",
      value: null,
      none: true,
    })
    assert.deepStrictEqual(harnessAnswerOf('{"ok":true,"value":[1]}'), {
      _tag: "Answered",
      value: [1],
      none: false,
    })
    assert.deepStrictEqual(harnessAnswerOf('{"ok":false,"error":"No."}'), {
      _tag: "Threw",
      message: "No.",
    })
    assert.deepStrictEqual(harnessAnswerOf('{"ok":"yes"}'), { _tag: "Unreadable" })
  })

  it("reads a call as { tool, args }, and nothing else", () => {
    assert.deepStrictEqual(toolAskOf('{"tool":"core.run","args":{"id":"r"}}'), {
      tool: "core.run",
      args: { id: "r" },
    })
    assert.deepStrictEqual(toolAskOf('{"tool":"core.kinds"}'), { tool: "core.kinds", args: {} })
    assert.isNull(toolAskOf('{"tool":""}'))
    assert.isNull(toolAskOf("[]"))
    assert.isNull(toolAskOf("not json"))
  })

  it("gives a script the DAIVE variables and TERM, no input and nothing else", () => {
    const env = scriptEnvOf(
      { runId: "r", workspaceDir: "/w", checkoutDir: "/c" },
      { input: "/t/input.json", tools: "/t/calls.sock", context: "/t/context.json" },
    )
    assert.deepStrictEqual(Object.keys(env).sort(), [...SCRIPT_VARIABLES].sort())
  })

  it("gives an isolated script a home of its own, no SSH agent nor XDG folder", () => {
    assert.deepStrictEqual(
      isolatedScriptEnvOf(
        { PATH: "/bin", HOME: "/Users/me", SSH_AUTH_SOCK: "/a", XDG_CONFIG_HOME: "/c" },
        "/t/home",
      ),
      { PATH: "/bin", HOME: "/t/home" },
    )
  })

  it("maps every string of a value, keys included", () => {
    const value = { a: ["x", 1, { b: "y" }], x: null }
    assert.deepStrictEqual([...stringsIn(value)].sort(), ["a", "b", "x", "y"])
    assert.deepStrictEqual(
      mapStrings(value, (text) => text.toUpperCase()),
      { A: ["X", 1, { B: "Y" }], X: null },
    )
  })

  it("sends whole lines, and the line being written last", () => {
    assert.deepStrictEqual(splitLines("one\ntwo\nthr", false), { send: "one\ntwo\n", keep: "thr" })
    assert.deepStrictEqual(splitLines("thr", false), { send: "", keep: "thr" })
    assert.deepStrictEqual(splitLines("thr", true), { send: "thr", keep: "" })
    assert.deepStrictEqual(linesOf("one\r\ntwo\n"), ["one", "two"])
    assert.deepStrictEqual(linesOf("one\n\nlast"), ["one", "", "last"])
    assert.deepStrictEqual(linesOf(""), [])
  })

  it("keeps the end of a log past its cap, cut at a line, and says so", () => {
    assert.strictEqual(keepTail("short", 10), "short")
    const kept = keepTail(`${"a".repeat(50)}\nend of it`, 20)
    assert.strictEqual(kept, `${LOG_CUT}end of it`)
    assert.isAtMost(kept.length, 20)
  })
})

describe("ScriptRunner", () => {
  it.live("gives no variable beyond the allow-list, the DAIVE ones and TERM", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const code = exported(
          `  for (const name of Object.keys(process.env)) console.log("env " + name)
  return {}`,
        )
        const { exit, lines } = yield* run(folder, code, {
          inputs: { iid: 42, label: "bug" },
          outputs: [],
        })
        assert.isTrue(Exit.isSuccess(exit), lines.join("\n"))
        const names = lines.filter((line) => line.startsWith("env ")).map((line) => line.slice(4))
        const allowed = new Set(["PATH", "HOME", "LANG", ...SCRIPT_VARIABLES, ...ADDED_BY_RUNTIME])
        assert.deepStrictEqual(
          names.filter((name) => !allowed.has(name)),
          [],
        )
        for (const name of SCRIPT_VARIABLES) assert.include(names, name)
        assert.notInclude(names, LEAK)
        assert.notInclude(names, "iid")
      }),
    ),
  )

  it.live("calls the default export with the input and daive, and keeps what it returns", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit, log } = yield* run(
          folder,
          exported(
            `  daive.log("in", daive.cwd.endsWith("/checkout"), daive.target?.label, daive.input.labels.length)
  return { count: input.labels.length, done: true, extra: { nested: [1, 2] } }`,
          ),
          {
            inputs: { labels: ["a", "b", "c"] },
            target: { kind: "demo.thing", id: "7", label: "thing 7" },
          },
        )
        assert.isTrue(Exit.isSuccess(exit), log)
        assert.include(log, "in true thing 7 3")
        if (Exit.isSuccess(exit)) {
          assert.deepStrictEqual(exit.value.outputs, { count: 3, done: true })
          assert.deepStrictEqual(exit.value.unparsed, {})
          assert.deepStrictEqual(exit.value.returned, {
            count: 3,
            done: true,
            extra: { nested: [1, 2] },
          })
        }
      }),
    ),
  )

  it.live("keeps any JSON as what it returned, and nothing when it returns nothing", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const listed = yield* run(folder, exported(`  return ["a", 1, null]`), { outputs: [] })
        assert.isTrue(Exit.isSuccess(listed.exit), listed.log)
        if (Exit.isSuccess(listed.exit))
          assert.deepStrictEqual(listed.exit.value.returned, ["a", 1, null])
        const none = yield* run(folder, exported(`  daive.log("nothing")`), { outputs: [] })
        assert.isTrue(Exit.isSuccess(none.exit), none.log)
        if (Exit.isSuccess(none.exit)) assert.isUndefined(none.exit.value.returned)
      }),
    ),
  )

  it.live("fails with what the default export throws, and the log so far", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit, log } = yield* run(
          folder,
          exported(`  console.log("before")\n  throw new Error("No branch here.")`),
          { outputs: [] },
        )
        const failed = failureOf(exit)
        assert.strictEqual(keyOf(failed.message), "scripts.end.threw")
        assert.include(JSON.stringify(failed.message), "No branch here.")
        assert.deepStrictEqual(failed.exit, { code: 1, signal: null })
        assert.include(log, "before")
      }),
    ),
  )

  it.live("fails a script with no default export, and one that exits before answering", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const none = yield* run(folder, `console.log("top level")\n`, { outputs: [] })
        const failed = failureOf(none.exit)
        assert.strictEqual(keyOf(failed.message), "scripts.end.threw")
        assert.include(JSON.stringify(failed.message), "no default export")
        const quit = yield* run(folder, exported(`  process.exit(0)`), { outputs: [] })
        assert.strictEqual(keyOf(failureOf(quit.exit).message), "scripts.end.noResult")
        const code = yield* run(folder, exported(`  process.exit(3)`), { outputs: [] })
        const exited = failureOf(code.exit)
        assert.strictEqual(keyOf(exited.message), "scripts.end.exited")
        assert.deepStrictEqual(exited.exit, { code: 3, signal: null })
      }),
    ),
  )

  it.live("refuses a result over 1 MiB", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit } = yield* run(folder, exported(`  return "x".repeat(1_100_000)`), {
          outputs: [],
        })
        assert.strictEqual(keyOf(failureOf(exit).message), "scripts.end.resultTooLarge")
      }),
    ),
  )

  it.live("refuses a returned output of the wrong type, or a missing required one", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const wrong = yield* run(folder, exported(`  return { count: "many" }`))
        assert.strictEqual(keyOf(failureOf(wrong.exit).message), "scripts.output.invalid")
        const missing = yield* run(folder, exported(`  return { done: true }`))
        assert.strictEqual(keyOf(failureOf(missing.exit).message), "scripts.output.missing")
      }),
    ),
  )

  it.live("leaves a { target } output given as text for the kind to parse", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit, log } = yield* run(folder, exported(`  return { mr: "team/api!42" }`), {
          outputs: [output("mr", { target: "demo.thing" })],
        })
        assert.isTrue(Exit.isSuccess(exit), log)
        if (Exit.isSuccess(exit)) {
          assert.deepStrictEqual(exit.value.outputs, {})
          assert.deepStrictEqual(exit.value.unparsed, { mr: "team/api!42" })
        }
      }),
    ),
  )

  it.live(
    "scrubs a vault value from the log, what it threw, its outputs and what it returned",
    () =>
      withRunner((folder) =>
        Effect.gen(function* () {
          const printed = yield* run(
            folder,
            exported(
              `  console.log("token ${SECRET} here")
  return { url: "https://oauth2:${SECRET}@example.test", ["${SECRET}"]: 1 }`,
            ),
            { outputs: [output("url", "string")] },
          )
          assert.isTrue(Exit.isSuccess(printed.exit), printed.log)
          assert.include(printed.log, `token ${MARK} here`)
          assert.notInclude(printed.log, SECRET)
          if (Exit.isSuccess(printed.exit)) {
            assert.include(String(printed.exit.value.outputs.url), MARK)
            assert.notInclude(JSON.stringify(printed.exit.value), SECRET)
          }
          const threw = yield* run(folder, exported(`  throw new Error("bad ${SECRET}")`), {
            outputs: [],
          })
          assert.notInclude(JSON.stringify(failureOf(threw.exit).message), SECRET)
          assert.notInclude(threw.log, SECRET)
        }),
      ),
  )

  it.live("sends its log by whole lines", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit, lines } = yield* run(
          folder,
          exported(
            `  process.stdout.write("first ")
  await new Promise((resolve) => setTimeout(resolve, 400))
  process.stdout.write("half\\nsecond line\\n")
  process.stdout.write("no end")`,
          ),
          { outputs: [] },
        )
        assert.isTrue(Exit.isSuccess(exit), lines.join("\n"))
        assert.deepStrictEqual(lines, ["first half", "second line", "no end"])
      }),
    ),
  )

  it.live("keeps the end of a log that came past its cap", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const { exit, lines } = yield* run(
          folder,
          exported(`  process.stdout.write("x".repeat(3_000_000))`),
          { outputs: [] },
        )
        assert.isTrue(Exit.isSuccess(exit))
        assert.strictEqual(lines[0], LOG_CUT.trimEnd())
        // The cap bounds what is held between two sends, not the sum of the sends: a tick that falls
        // while the flood goes on sends the marker alone (once per cut), so the markers pile up in
        // a log that is a sequence of sends. What is held at the last send is the marker and the
        // one line after it: that is the block to measure, and it is the end of the output.
        const markers = lines.filter((line) => line === LOG_CUT.trimEnd())
        const rest = lines.filter((line) => line !== LOG_CUT.trimEnd())
        assert.strictEqual(markers.length + rest.length, lines.length)
        assert.strictEqual(rest.length, 1)
        assert.match(rest[0] ?? "", /^x+$/)
        assert.isAtMost(LOG_CUT.length + (rest[0] ?? "").length, SCRIPT_LIMITS.logBytes)
        assert.isAbove((rest[0] ?? "").length, SCRIPT_LIMITS.logBytes / 2)
      }),
    ),
  )

  it.live("scrubs a vault value before it cuts a log past its cap, never leaving its end", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        // One line of vault values, no line ending, three times the cap: every cut falls in it.
        const { exit, lines } = yield* run(
          folder,
          exported(`  process.stdout.write(${JSON.stringify(`${SECRET} `)}.repeat(140_000))`),
          { outputs: [] },
        )
        assert.isTrue(Exit.isSuccess(exit))
        const rest = lines.filter((line) => line !== LOG_CUT.trimEnd())
        assert.isAbove(rest.length, 0)
        // What is left is the marker of the values and spaces (a marker may be cut, it says
        // nothing): no piece of the value itself.
        for (const line of rest) assert.match(line, /^[• ]+$/)
      }),
    ),
  )

  it.live("kills the process group on timeout", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        // Long enough for a slow machine to start the script, which writes its child's pid first.
        const { exit, cwd } = yield* run(folder, HANG, { timeout: 6, outputs: [] })
        const failed = failureOf(exit)
        assert.strictEqual(keyOf(failed.message), "scripts.end.timedOut")
        const pid = Number(yield* fs.readFileString(path.join(cwd, "pid")))
        assert.isAbove(pid, 0)
        // The background child was in the group: it is gone too.
        yield* Effect.sleep("200 millis")
        assert.isFalse(isAlive(pid), `the child ${pid} outlived the timeout`)
      }),
    ),
  )

  it.live("on Stop, kills the group and removes its socket and its temporary folder", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const runner = yield* ScriptRunner
        const log = yield* Ref.make<ReadonlyArray<string>>([])
        const { execution, cwd } = yield* executionOf(folder, HANG, log, { outputs: [] })
        const fiber = yield* Effect.forkChild(runner.execute(execution))
        const toolsOf = Effect.map(Ref.get(log), (lines) =>
          lines.find((line) => line.startsWith("tools="))?.slice("tools=".length),
        )
        yield* until(Effect.map(toolsOf, (found) => found !== undefined))
        const socket = (yield* toolsOf) ?? ""
        assert.isTrue(existsSync(socket))
        const pid = Number(yield* fs.readFileString(path.join(cwd, "pid")))
        yield* Fiber.interrupt(fiber)
        assert.isFalse(existsSync(socket), "the socket outlived the run")
        assert.isFalse(existsSync(dirname(socket)), "the temporary folder outlived the run")
        yield* Effect.sleep("200 millis")
        assert.isFalse(isAlive(pid), `the child ${pid} outlived the Stop`)
      }),
    ),
  )

  it.live("is not held by a child left in the background", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        // The child sleeps 30 s, past the run's timeout of 20: a run it held would end timed out.
        const { exit, log } = yield* run(
          folder,
          exported(
            `  spawn("sleep", ["30"], { stdio: "inherit" })\n  return { count: 1 }`,
            `import { spawn } from "node:child_process"\n`,
          ),
          { timeout: 20 },
        )
        assert.isTrue(Exit.isSuccess(exit), log)
      }),
    ),
  )

  it.live("runs $ for real in its checkout, and echoes the command in the log", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const code = exported(
          `  const said = await daive.$\`echo \${"two words"}\`\n  const where = await daive.$\`pwd\`\n  return { said, where }`,
        )
        const { exit, log, cwd } = yield* run(folder, code, { outputs: [] })
        assert.isTrue(Exit.isSuccess(exit), log)
        if (Exit.isSuccess(exit)) {
          const returned = exit.value.returned as { said: string; where: string }
          assert.strictEqual(returned.said, "two words")
          assert.isTrue(returned.where.endsWith(cwd.split("/").slice(-2).join("/")))
        }
        assert.include(log, "$ echo 'two words'")
      }),
    ),
  )
})

describe("ScriptRunner, the calls to Daive", () => {
  it.live("hands each call of daive:core to the run, and its refusal back as an error", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const asked = yield* Ref.make<ReadonlyArray<ToolAsk>>([])
        const call: ScriptCall = (ask) =>
          Effect.gen(function* () {
            yield* Ref.update(asked, (held) => [...held, ask])
            if (ask.tool === "core.state_get") return { value: 41 }
            if (ask.tool === "@function") return yield* Effect.fail("No, I said Cancel.")
            return null
          })
        const code = exported(
          `  await notify({ title: "Hello" })
  const kept = await state.get("count")
  try {
    await callFunction("demo.write", "thing 7", { text: "hi" })
  } catch (error) {
    console.log("refused: " + error.message)
  }
  return { count: kept + 1 }`,
          `import { notify, state } from "daive:core"\nimport { callFunction } from "daive:@functions"\n`,
        )
        const { exit, log } = yield* run(folder, code, { call })
        assert.isTrue(Exit.isSuccess(exit), log)
        assert.include(log, "refused: No, I said Cancel.")
        if (Exit.isSuccess(exit)) assert.deepStrictEqual(exit.value.outputs, { count: 42 })
        assert.deepStrictEqual(yield* Ref.get(asked), [
          { tool: "core.notify", args: { title: "Hello" } },
          { tool: "core.state_get", args: { key: "count" } },
          {
            tool: "@function",
            args: { id: "demo.write", target: "thing 7", input: { text: "hi" } },
          },
        ])
      }),
    ),
  )

  it.live("holds a call as long as its answer takes, out of the script's timeout", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const call: ScriptCall = () =>
          Effect.as(Effect.sleep("2500 millis"), { status: "succeeded" })
        const code = exported(
          `  const ended = await runs.wait("run-2", { timeout: 60 })
  return { done: ended.status === "succeeded", count: 1 }`,
          `import { runs } from "daive:core"\n`,
        )
        const { exit, log } = yield* run(folder, code, { call, timeout: 1 })
        assert.isTrue(Exit.isSuccess(exit), log)
        if (Exit.isSuccess(exit))
          assert.deepStrictEqual(exit.value.outputs, { count: 1, done: true })
      }),
    ),
  )

  it.live("stops a script past its ceiling, whatever a call it never awaits holds", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        // A call held longer than the run may last: the script does not await it, and works on.
        const call: ScriptCall = () => Effect.as(Effect.sleep("30 seconds"), null)
        const code = exported(
          `  runs.wait("run-2", { timeout: 60 }).catch(() => {})
  const start = Date.now()
  while (Date.now() - start < 15_000) await new Promise((resolve) => setTimeout(resolve, 100))
  return { count: 1 }`,
          `import { runs } from "daive:core"\n`,
        )
        const started = Date.now()
        const { exit } = yield* run(folder, code, { call, timeout: 1, ceiling: 3 })
        const failed = failureOf(exit)
        assert.strictEqual(keyOf(failed.message), "scripts.end.pastCeiling")
        assert.deepStrictEqual(JSON.parse(JSON.stringify(failed.message)).params, { seconds: 3 })
        assert.isBelow(Date.now() - started, 10_000)
      }),
    ),
  )

  it.live("answers a call whose answer died with Daive's failure, not its words", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const call: ScriptCall = () => Effect.die(new Error("internal detail"))
        const code = exported(
          `  try { await notify({ title: "x" }) } catch (error) { console.log("said: " + error.message) }`,
          `import { notify } from "daive:core"\n`,
        )
        const { exit, log } = yield* run(folder, code, { call, outputs: [] })
        assert.isTrue(Exit.isSuccess(exit), log)
        assert.include(log, "said: Daive could not answer this call.")
        assert.notInclude(log, "internal detail")
      }),
    ),
  )

  it.live("refuses a call larger than 1 MiB, with why", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const code = exported(
          `  try { await notify({ title: "x".repeat(1_100_000) }) } catch (error) { console.log("said: " + error.message) }`,
          `import { notify } from "daive:core"\n`,
        )
        const { exit, log } = yield* run(folder, code, {
          call: () => Effect.succeed(null),
          outputs: [],
        })
        assert.isTrue(Exit.isSuccess(exit), log)
        assert.include(log, "said: A call to Daive carries 1048576 bytes at most.")
      }),
    ),
  )

  it.live(
    "resolves a generated daive:<id> module, and names the known ones for an unknown one",
    () =>
      withRunner((folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const modules = path.join(folder, "modules")
          yield* fs.makeDirectory(modules)
          const demo = path.join(modules, "demo.ts")
          yield* fs.writeFileString(
            demo,
            `import { callFunction } from "daive:@functions"
export const echo = (text: string) => callFunction("demo.echo", null, { text })
`,
          )
          const call: ScriptCall = (ask) =>
            Effect.succeed({ said: (ask.args as { input: { text: string } }).input.text })
          const known = yield* run(
            folder,
            exported(
              `  return { count: (await echo("hello")).said.length }`,
              `import { echo } from "daive:demo"\n`,
            ),
            { call, modules: { demo } },
          )
          assert.isTrue(Exit.isSuccess(known.exit), known.log)
          if (Exit.isSuccess(known.exit))
            assert.deepStrictEqual(known.exit.value.outputs, { count: 5 })

          const unknown = yield* run(folder, exported(`  return {}`, `import "daive:nope"\n`), {
            modules: { demo },
            outputs: [],
          })
          const failed = failureOf(unknown.exit)
          assert.strictEqual(keyOf(failed.message), "scripts.end.threw")
          assert.include(JSON.stringify(failed.message), "Daive gives no module daive:nope")
          assert.include(JSON.stringify(failed.message), "daive:demo")
          assert.include(JSON.stringify(failed.message), "daive:core")
        }),
      ),
  )
})

describe("ScriptRunner, the variables of the project", () => {
  const variables = [
    { name: "devs", value: [{ login: "ada" }, { login: 'l\'\u2028"grace"' }] },
    { name: "limit", value: 3 },
  ]

  it.live("gives the ones named, as values nothing changes", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const read = yield* run(
          folder,
          exported(
            `  let kept = false
  try { devs[0].login = "eve" } catch { kept = true }
  try { devs.push({ login: "eve" }) } catch { kept = kept && true }
  if (!kept || devs[0].login !== "ada" || devs[1].login.length !== 10) throw new Error("changed")
  return { count: devs.length + max }`,
            `import { devs, limit as max } from "daive:variables"\n`,
          ),
          { variables },
        )
        assert.isTrue(Exit.isSuccess(read.exit), read.log)
        if (Exit.isSuccess(read.exit)) assert.deepStrictEqual(read.exit.value.outputs, { count: 5 })
      }),
    ),
  )

  it.live("fails on one Daive did not see it use, rather than give it", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const missed = yield* run(
          folder,
          exported(`  return { count: limit }`, `import { limit } from "daive:variables"\n`),
          { variables: variables.slice(0, 1) },
        )
        assert.include(JSON.stringify(failureOf(missed.exit).message), "limit")
      }),
    ),
  )
})

describe("ScriptRunner, what it loads: the folder as approved, and packages", () => {
  /** The message the execution failed with, as JSON. */
  const refusalOf = <A>(exit: Exit.Exit<A, ScriptFailed>) => {
    const failed = failureOf(exit)
    assert.strictEqual(keyOf(failed.message), "scripts.end.threw")
    return JSON.stringify(failed.message)
  }

  it.live("loads the folder's own files, dot files and require() included", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const code = exported(
          `  const require = createRequire(import.meta.url)
  return { count: a + b + require("./lib/c.cjs") }`,
          `import { createRequire } from "node:module"
import { a } from "./.impl.ts"
import { b } from "./lib/b.ts"
`,
        )
        const { exit, log } = yield* run(folder, code, {
          beside: {
            ".impl.ts": "export const a: number = 1\n",
            "lib/b.ts": "export const b = 2\n",
            "lib/c.cjs": 'module.exports = require("./d.cjs") + 3\n',
            "lib/d.cjs": "module.exports = 4\n",
          },
        })
        assert.isTrue(Exit.isSuccess(exit), log)
        if (Exit.isSuccess(exit)) assert.deepStrictEqual(exit.value.outputs, { count: 10 })
      }),
    ),
  )

  it.live("refuses a file of the folder changed after Daive checked it, or never approved", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        // script.ts approved with other content than what is on disk: a write in between.
        const changed = yield* run(folder, exported("  return { count: 1 }"), {
          files: [{ path: "script.ts", hash: "0".repeat(64) }],
        })
        assert.include(refusalOf(changed.exit), "script.ts is not as approved")

        // A file the approval does not hold: written after it.
        const code = exported(
          "  return { count: helper }",
          'import { helper } from "./helper.ts"\n',
        )
        const approved = yield* run(folder, code, {
          beside: { "helper.ts": "export const helper = 1\n" },
        })
        assert.isTrue(Exit.isSuccess(approved.exit), approved.log)
        const scriptFolder = path.join(folder, "script")
        const files = (yield* folderFingerprintsOf(fs, path, scriptFolder)).filter(
          (one) => one.path !== "helper.ts",
        )
        const unapproved = yield* run(folder, code, { files })
        assert.include(refusalOf(unapproved.exit), "helper.ts is not as approved")
        assert.notInclude(unapproved.log, "helper = 1")
      }),
    ),
  )

  it.live("refuses a file of what an editor leaves, which its digest leaves out", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const code = exported(
          "  return { count: helper }",
          'import { helper } from "./.vscode/helper.ts"\n',
        )
        // Approved as the folder reads, which is what a save or my launch approves.
        const { exit, log } = yield* run(folder, code, {
          beside: {
            ".vscode/helper.ts": "export const helper = 1\n",
            ".DS_Store": "\0",
            "script.ts~": "export default 1\n",
          },
        })
        assert.include(refusalOf(exit), ".vscode/helper.ts is not as approved")
        assert.notInclude(log, "helper = 1")
        const read = yield* folderFingerprintsOf(fs, path, path.join(folder, "script"))
        assert.deepStrictEqual(
          read.map((one) => one.path),
          ["script.ts"],
        )
      }),
    ),
  )

  it.live("refuses a file outside the folder: by a relative or absolute path, or require()", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const outside = path.join(folder, "outside.ts")
        yield* fs.writeFileString(outside, "export const o = 1\n")
        yield* fs.writeFileString(path.join(folder, "outside.cjs"), "module.exports = 1\n")
        for (const [specifier, code] of [
          [
            "../outside.ts",
            exported("  return { count: o }", 'import { o } from "../outside.ts"\n'),
          ],
          [
            outside,
            exported("  return { count: o }", `import { o } from ${JSON.stringify(outside)}\n`),
          ],
          [
            "../outside.cjs",
            exported(
              '  return { count: createRequire(import.meta.url)("../outside.cjs") }',
              'import { createRequire } from "node:module"\n',
            ),
          ],
        ] as const) {
          const { exit } = yield* run(folder, code)
          const said = refusalOf(exit)
          assert.include(said, `script.ts imports \\"${specifier}\\"`, said)
          assert.include(said, "outside the script's folder", said)
        }
      }),
    ),
  )

  it.live("loads a package of a node_modules above the folder, not a name leading elsewhere", () =>
    withRunner((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const lib = path.join(folder, "node_modules", "some-lib")
        yield* fs.makeDirectory(lib, { recursive: true })
        yield* fs.writeFileString(
          path.join(lib, "package.json"),
          JSON.stringify({ name: "some-lib", type: "module", exports: "./index.js" }),
        )
        yield* fs.writeFileString(path.join(lib, "index.js"), 'export { two } from "./two.js"\n')
        yield* fs.writeFileString(path.join(lib, "two.js"), "export const two = 2\n")
        const packaged = yield* run(
          folder,
          exported("  return { count: two }", 'import { two } from "some-lib"\n'),
        )
        assert.isTrue(Exit.isSuccess(packaged.exit), packaged.log)
        if (Exit.isSuccess(packaged.exit))
          assert.deepStrictEqual(packaged.exit.value.outputs, { count: 2 })

        // The project's `imports`: a name, but it leads to the project's own sources.
        yield* fs.writeFileString(
          path.join(folder, "package.json"),
          JSON.stringify({
            name: "project",
            type: "module",
            imports: { "#shared": "./shared.js" },
          }),
        )
        yield* fs.writeFileString(path.join(folder, "shared.js"), "export const s = 1\n")
        const named = yield* run(
          folder,
          exported("  return { count: s }", 'import { s } from "#shared"\n'),
        )
        assert.include(refusalOf(named.exit), "outside the script's folder")
      }),
    ),
  )
})

describe("ScriptRunner, a copy of a script's folder kept elsewhere", () => {
  it.live(
    "finds the project's packages as from the script's place, and its own files in the copy",
    () =>
      withRunner((folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          // The project, with a package; the copy lives outside it (a test, under Daive's home).
          const project = path.join(folder, "project")
          const lib = path.join(project, "node_modules", "some-lib")
          yield* fs.makeDirectory(lib, { recursive: true })
          yield* fs.writeFileString(
            path.join(lib, "package.json"),
            JSON.stringify({ name: "some-lib", type: "module", exports: "./index.js" }),
          )
          yield* fs.writeFileString(path.join(lib, "index.js"), "export const two = 2\n")
          const code = exported(
            "  return { count: two + three }",
            'import { two } from "some-lib"\nimport { three } from "./lib/three.ts"\n',
          )
          const beside = { "lib/three.ts": "export const three: number = 3\n" }
          const copied = yield* run(folder, code, {
            beside,
            packagesFrom: path.join(project, "scripts", "counter"),
          })
          assert.isTrue(Exit.isSuccess(copied.exit), copied.log)
          if (Exit.isSuccess(copied.exit))
            assert.deepStrictEqual(copied.exit.value.outputs, { count: 5 })

          // Where it is, the copy has no package above it.
          const alone = yield* run(folder, code, { beside })
          assert.isTrue(Exit.isFailure(alone.exit))
          assert.include(JSON.stringify(failureOf(alone.exit).message), "some-lib")
        }),
      ),
  )
})

describe("ScriptRunner, an isolated script", () => {
  /** An allow-list that holds the person's home, SSH agent and configuration folder. */
  const personal = () => ({
    PATH: "/usr/bin:/bin",
    HOME: "/Users/someone",
    SSH_AUTH_SOCK: "/private/tmp/agent.sock",
    XDG_CONFIG_HOME: "/Users/someone/.config",
  })
  const PRINT = exported(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the script's own template.
    '  console.log(`home=${process.env.HOME}\\nagent=${process.env.SSH_AUTH_SOCK ?? ""}\\nconfig=${process.env.XDG_CONFIG_HOME ?? ""}`)',
  )

  it.live("runs with a home of its own, without the SSH agent or the person's folders", () =>
    withRunner(
      (folder) =>
        Effect.gen(function* () {
          const { exit, log } = yield* run(folder, PRINT, { outputs: [], isolated: true })
          assert.isTrue(Exit.isSuccess(exit), log)
          assert.notInclude(log, "/Users/someone")
          assert.match(log, /^agent=$/m)
          assert.match(log, /^config=$/m)
          assert.match(/home=(.*)/.exec(log)?.[1] ?? "", /daive-script-.*\/home$/)
        }),
      personal,
    ),
  )

  it.live("keeps them for a script that is not isolated", () =>
    withRunner(
      (folder) =>
        Effect.gen(function* () {
          const { exit, log } = yield* run(folder, PRINT, { outputs: [] })
          assert.isTrue(Exit.isSuccess(exit), log)
          assert.include(log, "home=/Users/someone")
          assert.include(log, "agent=/private/tmp/agent.sock")
        }),
      personal,
    ),
  )
})
