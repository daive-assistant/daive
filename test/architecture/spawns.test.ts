import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { workspaceTops } from "./layout.ts"
import { sourcesOf } from "./scan.ts"
import {
  CHILD_ENV,
  CONFIG,
  ENV_MESSAGE,
  LAUNCHER,
  RUNTIME,
  scanned,
  spawnsJudged,
  spawnTopsJudged,
  spawnViolations,
} from "./spawns.rules.ts"

describe("child processes and the environment", () => {
  const sources = sourcesOf(...scanned())

  it("read the sources of the packages and the plugins", () => {
    assert.isAbove(sources.length, 10)
  })

  it("are read in every folder the rules name, where each file they name is (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(spawnsJudged(sources)), [])
  })

  it("are read under every top of the workspace, but those said why not (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(spawnTopsJudged(workspaceTops())), [])
  })

  it("fail on a top the workspace gains, until it is read or said left out", () => {
    const [message, ...others] = idleRules(spawnTopsJudged([...workspaceTops(), "tools"]))
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /the workspace's tools\/: judged nothing/)
  })

  it("start every child with an env from ChildEnv and extendEnv false, and read process.env nowhere else", () => {
    assert.deepStrictEqual(
      spawnViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })
})

describe("the spawn rules reject", () => {
  const check = (path: string, text: string) =>
    spawnViolations([{ path, text }]).map((v) => v.message)
  const PLUGIN = "examples/demo/plugins/demo/src/server/a.ts"
  const SERVER = "packages/core/src/server/plugins/application/a.ts"

  it("the daive command starting a server with the environment as it is", () => {
    assert.deepStrictEqual(
      check(
        LAUNCHER,
        `import { spawn } from "node:child_process"\nspawn(node, [entry], { stdio: "inherit" })`,
      ),
      [
        "the command starts a process with an `env` built by serverEnv, sandboxServerEnv or keeperEnv",
      ],
    )
    assert.deepStrictEqual(
      check(LAUNCHER, `spawn(node, [entry], { env: { ...process.env, DAIVE_HOME: home } })`),
      [
        "the command starts a process with an `env` built by serverEnv, sandboxServerEnv or keeperEnv",
      ],
    )
    assert.deepStrictEqual(
      check(
        LAUNCHER,
        `import { spawn } from "node:child_process"\nconst env = process.env\nspawn(node, [entry], { env: serverEnv(env, { DAIVE_HOME: home }) })`,
      ),
      [],
    )
    assert.deepStrictEqual(
      check(
        LAUNCHER,
        `spawn(node, [entry], { env: sandboxServerEnv(env, { DAIVE_PROJECT: root }) })`,
      ),
      [],
    )
    // Only the launcher: another file of the command, or of the core, starts nothing.
    assert.match(
      check("packages/core/src/vite/index.ts", `import { spawn } from "node:child_process"`)[0] ??
        "",
      /node:child_process/,
    )
    assert.match(
      check("packages/core/src/cli/ports.ts", `const a = process.env.DAIVE_SERVER_PORT`)[0] ?? "",
      /process\.env/,
    )
  })

  it("a command with no env", () => {
    assert.match(check(PLUGIN, `ChildProcess.make("git", ["status"])`)[0] ?? "", /must pass `env`/)
  })

  it("a command with an env that does not come from ChildEnv", () => {
    assert.match(
      check(
        PLUGIN,
        `ChildProcess.make("git", [], { env: { PATH: "/bin" }, extendEnv: false })`,
      )[0] ?? "",
      /must pass `env`/,
    )
  })

  it("a command that extends the server's environment", () => {
    assert.match(
      check(
        PLUGIN,
        `ChildProcess.make("git", [], { env: childEnv.forGit(), extendEnv: true })`,
      )[0] ?? "",
      /extendEnv: false/,
    )
  })

  it("a command from a template", () => {
    assert.match(check(SERVER, "ChildProcess.make`ls`")[0] ?? "", /takes no options/)
  })

  it("accepts the command that follows the rule", () => {
    assert.deepStrictEqual(
      check(
        SERVER,
        `ChildProcess.make("git", args, { cwd, env: yield* childEnv.forGit(), extendEnv: false })`,
      ),
      [],
    )
  })

  it("node:child_process", () => {
    assert.match(
      check(SERVER, `import { spawn } from "node:child_process"`)[0] ?? "",
      /ChildProcess\.make/,
    )
  })

  it("process.env anywhere but its two files", () => {
    assert.match(check(SERVER, `const a = process.env.HOME`)[0] ?? "", /process\.env/)
    // A plugin that holds `process` is told that too (below).
    assert.include(check(PLUGIN, `const { env } = process`), ENV_MESSAGE)
    assert.match(check(SERVER, `import { env } from "node:process"`)[0] ?? "", /process\.env/)
    assert.match(
      check("packages/sandbox/src/main.ts", `const home = process.env.DAIVE_HOME`)[0] ?? "",
      /process\.env/,
    )
    assert.deepStrictEqual(check(CONFIG, `const a = process.env.HOME`), [])
    assert.deepStrictEqual(check(CHILD_ENV, `const a = process.env`), [])
    assert.deepStrictEqual(check(SERVER, `// process.env\nconst a = "process.env"`), [])
  })

  it("a module a plugin names by a computed string, or process it holds, which no rule would see", () => {
    const evasions = [
      `const load = createRequire(import.meta.url)\nload(["node:child", "process"].join("_"))`,
      "const proc = process\nproc.env",
      `Reflect.get(process, "env")`,
      `await import(\`node:\${name}\`)`,
      `await import(["@daive", "core"].join("/"))`,
      "require(name)",
      "const { env } = globalThis.process ?? process",
    ]
    for (const text of evasions) {
      assert.isNotEmpty(check(PLUGIN, text), text)
      // A plugin's runtime is a child's: it may.
      assert.isEmpty(check("plugins/demo/src/runtime/core.ts", text), text)
    }
    for (const text of [
      `const types = createRequire(import.meta.url).resolve("@types/node/package.json")`,
      "const node = process.execPath",
      `const loaded = await import("./b.ts")`,
      `type Daive = import("daive:core").Daive`,
      "one.process = held",
      `const quoted = \`process \${count}\``,
    ]) {
      assert.deepStrictEqual(check(PLUGIN, text), [], text)
    }
  })

  it("a process started or the environment read outside a plugin's runtime, and accepts both in it", () => {
    for (const at of ["plugins/demo", "examples/demo/plugins/demo"]) {
      const runtime = `${at}/src/runtime/core.ts`
      assert.deepStrictEqual(
        check(
          runtime,
          `import { spawn } from "node:child_process"\nconst home = process.env.HOME\nspawn("git", [])`,
        ),
        [],
      )
      for (const side of ["server", "web", "shared", "sandbox"]) {
        const file = `${at}/src/${side}/runtime.ts`
        assert.match(
          check(file, `import { spawn } from "node:child_process"`)[0] ?? "",
          /node:child_process/,
          file,
        )
        assert.match(check(file, `const home = process.env.HOME`)[0] ?? "", /process\.env/, file)
      }
      // A plugin's tests are not its runtime either.
      assert.match(
        check(`${at}/test/runtime/a.ts`, `const home = process.env.HOME`)[0] ?? "",
        /process\.env/,
      )
    }
    // Nor is a folder named so in the core.
    assert.match(
      check(
        "packages/core/src/server/runtime/a.ts",
        `import { spawn } from "node:child_process"`,
      )[0] ?? "",
      /node:child_process/,
    )
  })

  it("a folder that does not exist, and a file they name that is gone", () => {
    const tree = [CHILD_ENV, CONFIG, LAUNCHER, "plugins/demo/src/runtime/core.ts"].map((path) => ({
      path,
      text: "",
    }))
    const folders = ["packages/core/src"]
    assert.deepStrictEqual(idleRules(spawnsJudged(tree, folders)), [])
    const [message, ...others] = idleRules(spawnsJudged(tree, [...folders, "packages/core/lib"]))
    assert.deepStrictEqual(others, [])
    assert.match(
      message ?? "",
      /^child processes and the environment: packages\/core\/lib: judged nothing/,
    )
    assert.match(
      idleRules(
        spawnsJudged(
          tree.filter((one) => one.path !== CHILD_ENV),
          folders,
        ),
      )[0] ?? "",
      /^child processes and the environment name: packages\/core\/src\/server\/platform\/ChildEnv\.ts/,
    )
    // The exception for a runtime fails the day no plugin has one.
    assert.deepStrictEqual(
      idleRules(
        spawnsJudged(
          tree.filter((one) => !one.path.includes("/runtime/")),
          folders,
        ),
      ),
      [
        `child processes and the environment, a plugin's runtime: ${RUNTIME}: judged nothing. If what it names moved, name it where it is now`,
      ],
    )
  })
})
