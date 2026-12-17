import { describe, expect, it } from "vitest"
import {
  COMMANDS,
  type Command,
  ENTRIES,
  entryOf,
  entryUrlOf,
  isServerSource,
  parse,
  sandboxServerEnv,
  serverEnv,
  take,
} from "./commands.ts"
import { FORBIDDEN_PORTS, offsetOf, PORTS, portOf } from "./ports.ts"

const commands = Object.keys(COMMANDS) as ReadonlyArray<Command>

describe("the table of commands", () => {
  it("only dev and start reach the real entry point", () => {
    expect(commands.filter((command) => entryOf(command) === "main")).toEqual(["dev", "start"])
  })

  it("build and sandbox never do", () => {
    expect(entryOf("build")).toBeNull()
    expect(entryOf("sandbox")).toBe("sandbox")
    expect(entryOf("happen")).toBe("sandbox")
    expect(ENTRIES.sandbox).not.toBe(ENTRIES.main)
  })

  it("finds the real entry built like the command that starts it", () => {
    // From the sources, the source beside them.
    expect(entryUrlOf(ENTRIES.main, "file:///work/packages/core/src/cli/launch.ts").pathname).toBe(
      "/work/packages/core/src/server/main.ts",
    )
    // From an installed package, which holds only what was built.
    expect(
      entryUrlOf(ENTRIES.main, "file:///site/node_modules/@daive/core/dist/cli/launch.js").pathname,
    ).toBe("/site/node_modules/@daive/core/dist/server/main.js")
  })

  it("only what runs on the project's state takes --home for itself", () => {
    expect(commands.filter((command) => COMMANDS[command].state)).toEqual(["dev", "start", "build"])
  })
})

describe("parse", () => {
  it("reads a command, its project and its home", () => {
    expect(parse(["dev", "--project", "site", "--home=/tmp/h"])).toEqual({
      _tag: "Run",
      asked: { command: "dev", project: "site", home: "/tmp/h", rest: [] },
    })
  })

  it("leaves a sandbox command its own options, its home too", () => {
    expect(parse(["sandbox", "--keep", "--home", "/tmp/s", "--project=site"])).toEqual({
      _tag: "Run",
      asked: {
        command: "sandbox",
        project: "site",
        home: null,
        rest: ["--keep", "--home", "/tmp/s"],
      },
    })
  })

  it("leaves happen its cue and its options", () => {
    expect(parse(["happen", "hello/wave", "--args", "{}", "--project", "site"])).toEqual({
      _tag: "Run",
      asked: {
        command: "happen",
        project: "site",
        home: null,
        rest: ["hello/wave", "--args", "{}"],
      },
    })
  })

  it("says its usage when asked, and what is wrong otherwise", () => {
    expect(parse([])).toEqual({ _tag: "Usage", problem: null })
    expect(parse(["--help"])).toEqual({ _tag: "Usage", problem: null })
    expect(parse(["serve"])).toEqual({ _tag: "Usage", problem: 'daive knows no command "serve".' })
    expect(parse(["dev", "--project"])).toEqual({
      _tag: "Usage",
      problem: "--project names a folder.",
    })
    expect(parse(["start", "--home", "--project", "x"])).toEqual({
      _tag: "Usage",
      problem: "--home names a folder.",
    })
    expect(parse(["dev", "--port", "3"])).toEqual({
      _tag: "Usage",
      problem: "daive dev takes --project and --home only, not --port 3.",
    })
  })
})

describe("take", () => {
  it("takes an option in both spellings, the last one said", () => {
    expect(take(["a", "--home", "x", "b", "--home=y"], "--home")).toEqual({
      value: "y",
      rest: ["a", "b"],
      bare: false,
    })
    expect(take(["--homestead", "x"], "--home").rest).toEqual(["--homestead", "x"])
  })
})

describe("serverEnv", () => {
  it("keeps the person's environment, and says the four variables itself", () => {
    const env = serverEnv(
      {
        PATH: "/usr/bin",
        DAIVE_WEB_DIST: "/another/run",
        DAIVE_HOME: "/ambient",
        DAIVE_SERVER_PORT: "1",
        DAIVE_PROJECT: "/ambient/project",
        DAIVE_SANDBOX_PACE_MS: "0",
      },
      { DAIVE_PROJECT: "/site", DAIVE_SERVER_PORT: "7111" },
    )
    expect(env).toEqual({
      PATH: "/usr/bin",
      DAIVE_SANDBOX_PACE_MS: "0",
      DAIVE_PROJECT: "/site",
      DAIVE_SERVER_PORT: "7111",
    })
  })

  it("gives the server the run's access token, never one left in the shell", () => {
    const ambient = { PATH: "/usr/bin", DAIVE_ACCESS_TOKEN: "stale-token-of-another-run" }
    expect(serverEnv(ambient, {}).DAIVE_ACCESS_TOKEN).toBeUndefined()
    expect(serverEnv(ambient, { DAIVE_ACCESS_TOKEN: "this-run" }).DAIVE_ACCESS_TOKEN).toBe(
      "this-run",
    )
    expect(sandboxServerEnv(ambient, {}).DAIVE_ACCESS_TOKEN).toBeUndefined()
    expect(sandboxServerEnv(ambient, { DAIVE_ACCESS_TOKEN: "this-run" }).DAIVE_ACCESS_TOKEN).toBe(
      "this-run",
    )
  })
})

describe("sandboxServerEnv", () => {
  it("keeps no account and no credential of the person", () => {
    const env = sandboxServerEnv(
      {
        PATH: "/usr/bin",
        HOME: "/home/someone",
        LANG: "en_US.UTF-8",
        ANTHROPIC_API_KEY: "sk-ant",
        CLAUDE_CODE_OAUTH_TOKEN: "oauth",
        AWS_SECRET_ACCESS_KEY: "aws",
        GITLAB_TOKEN: "glpat",
        NODE_OPTIONS: "--require /somewhere/hook.js",
        DAIVE_HOME: "/ambient",
        DAIVE_SANDBOX_PACE_MS: "0",
      },
      { DAIVE_PROJECT: "/site" },
    )
    expect(env).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/someone",
      LANG: "en_US.UTF-8",
      DAIVE_SANDBOX_PACE_MS: "0",
      DAIVE_PROJECT: "/site",
    })
  })
})

describe("isServerSource", () => {
  it("is a source a server runs", () => {
    for (const file of ["daive.config.ts", "todo/src/server/index.ts", "todo/daive-plugin.json"]) {
      expect(isServerSource(file), file).toBe(true)
    }
  })

  it("is not what only the browser loads, a test, what is built or installed, nor the state", () => {
    for (const file of [
      "todo/src/web/index.tsx",
      "todo/src/web/model.ts",
      "todo/src/server/index.test.ts",
      "todo/test/plugin.test.ts",
      "todo/dist/server/index.js",
      "node_modules/effect/index.ts",
      ".daive/settings.json",
      ".daive-sandbox.json",
      ".daive-dev.json",
      "README.md",
    ]) {
      expect(isServerSource(file), file).toBe(false)
    }
  })
})

describe("portOf", () => {
  it("never takes a port of the person's own tools, even set by hand", async () => {
    for (const port of FORBIDDEN_PORTS) {
      await expect(portOf(String(port), PORTS.server, 10)).rejects.toThrow(String(port))
    }
    await expect(portOf("6543", PORTS.server, 10)).resolves.toBe(6543)
  })

  it("has no range that holds one", () => {
    for (const range of Object.values(PORTS)) {
      for (const port of FORBIDDEN_PORTS) {
        expect(port < range.base || port >= range.limit, `${port} in ${range.base}`).toBe(true)
      }
    }
  })
})

describe("offsetOf", () => {
  it("is never zero, stable for a path, and keeps a project below the next range", () => {
    for (const path of ["/", "/work/site", "/work/other", "/home/ana/projects/daive"]) {
      const offset = offsetOf(path)
      expect(offset).toBe(offsetOf(path))
      expect(offset).toBeGreaterThanOrEqual(10)
      expect(offset).toBeLessThanOrEqual(620)
      expect(PORTS.server.base + offset).toBeLessThan(PORTS.server.limit)
      expect(PORTS.web.base + offset).toBeLessThan(PORTS.web.limit)
      expect(PORTS.sandboxServer.base + offset).toBeLessThan(PORTS.sandboxServer.limit)
      expect(PORTS.sandboxWeb.base + offset).toBeLessThan(PORTS.sandboxWeb.limit)
    }
    expect(offsetOf("/work/site")).not.toBe(offsetOf("/work/other"))
  })
})
