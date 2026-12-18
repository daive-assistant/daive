import { assert, describe, it } from "@effect/vitest"
import {
  absolutePath,
  BASE_ALLOW,
  claudeCodeEnvOf,
  FORCED_GIT_CONFIG,
  gitEnvOf,
  pick,
} from "../../../src/server/platform/index.ts"

/** An environment as a server started from a shell, or from Claude Code, may have it. */
const SERVER_ENV = {
  PATH: "/usr/bin:/bin",
  HOME: "/home/someone",
  LANG: "fr_FR.UTF-8",
  LC_CTYPE: "UTF-8",
  HTTPS_PROXY: "http://proxy:3128",
  GITLAB_TOKEN: "glpat-secret",
  AWS_SECRET_ACCESS_KEY: "aws-secret",
  ANTHROPIC_API_KEY: "sk-ant",
  CLAUDE_CODE_ENTRYPOINT: "cli",
  CLAUDECODE: "1",
  GIT_DIR: "/elsewhere/.git",
  NODE_OPTIONS: "--inspect",
  DAIVE_HOME: "/home/someone/project/.daive",
  UNSET: undefined,
}

describe("the environment of a child", () => {
  it("keeps only what the base allow-list names", () => {
    const base = pick(SERVER_ENV, BASE_ALLOW)
    assert.deepStrictEqual(Object.keys(base).toSorted(), [
      "HOME",
      "HTTPS_PROXY",
      "LANG",
      "LC_CTYPE",
      "PATH",
    ])
  })

  it("gives no relative folder of PATH, which a child would find from its own folder", () => {
    // What `pnpm exec daive start` gives the server: its own `.bin` first, relative.
    const path = "./node_modules/.bin:/project/node_modules/.bin::bin:/usr/bin:/bin"
    assert.strictEqual(absolutePath(path), "/project/node_modules/.bin:/usr/bin:/bin")
    assert.strictEqual(pick({ ...SERVER_ENV, PATH: path }, BASE_ALLOW).PATH, absolutePath(path))
    assert.strictEqual(claudeCodeEnvOf({ PATH: path }).PATH, absolutePath(path))
  })

  it("gives Claude Code its credentials, and its own entrypoint, never the others' secrets", () => {
    const env = claudeCodeEnvOf(SERVER_ENV)
    assert.strictEqual(env.ANTHROPIC_API_KEY, "sk-ant")
    assert.strictEqual(env.AWS_SECRET_ACCESS_KEY, "aws-secret")
    assert.strictEqual(env.CLAUDE_CODE_ENTRYPOINT, "sdk-ts")
    // A call of a tool of Daive is never sent to the background on its own.
    assert.strictEqual(env.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, "0")
    assert.isUndefined(env.GITLAB_TOKEN)
    assert.isUndefined(env.GIT_DIR)
    assert.isUndefined(env.NODE_OPTIONS)
    assert.isUndefined(env.DAIVE_HOME)
    assert.isUndefined(env.CLAUDECODE)
  })

  it("gives git no GIT_* of the server, no prompt, C messages and forced config", () => {
    const env = gitEnvOf({ PATH: "/bin", GIT_DIR: "/elsewhere/.git" }, { GIT_AUTHOR_NAME: "Daive" })
    assert.isUndefined(env.GIT_DIR)
    assert.strictEqual(env.GIT_AUTHOR_NAME, "Daive")
    assert.strictEqual(env.LC_ALL, "C")
    assert.strictEqual(env.GIT_TERMINAL_PROMPT, "0")
    assert.strictEqual(env.GIT_CONFIG_COUNT, String(FORCED_GIT_CONFIG.length))
    assert.strictEqual(env.GIT_CONFIG_KEY_0, "core.hooksPath")
    assert.strictEqual(env.GIT_CONFIG_VALUE_0, "/dev/null")
  })
})
