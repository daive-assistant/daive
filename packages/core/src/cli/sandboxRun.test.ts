import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  afterExit,
  alreadyRunning,
  claimRunFile,
  firstStart,
  happenArgs,
  INTERRUPTED_EXIT_CODE,
  isAlive,
  launcherOwnedRefusal,
  RESTART_EXIT_CODE,
  restartOf,
  restartSeedOf,
  runningSandbox,
  sandboxRunOf,
  startArgs,
} from "./sandboxRun.ts"

describe("happenArgs", () => {
  it("sends the cue to the sandbox the project runs", () => {
    expect(happenArgs(["hello/wave", "--args", '{"n":2}'], "/site/.daive-sandbox.json")).toEqual([
      "happen",
      "hello/wave",
      "--args",
      '{"n":2}',
      "--state",
      "/site/.daive-sandbox.json",
    ])
  })

  it("leaves the sandbox the person names", () => {
    expect(happenArgs(["hello/wave", "--url", "http://localhost:7400"], "/f")).toEqual([
      "happen",
      "hello/wave",
      "--url",
      "http://localhost:7400",
    ])
    expect(happenArgs(["hello/wave", "--state=/other.json"], "/f")).toEqual([
      "happen",
      "hello/wave",
      "--state=/other.json",
    ])
  })
})

describe("the start of a sandbox", () => {
  it("keeps the person's options, and takes home and seed apart", () => {
    const start = firstStart([
      "--keep",
      "--home",
      "/tmp/h",
      "--watch",
      "--built",
      "--seed=ready",
      "--pace",
      "0",
      "--restart-file",
      "/elsewhere",
    ])
    expect(start).toEqual({
      base: ["--keep", "--pace", "0"],
      home: "/tmp/h",
      made: false,
      seed: "ready",
    })
    expect(startArgs(start)).toEqual([
      "--keep",
      "--pace",
      "0",
      "--home",
      "/tmp/h",
      "--seed",
      "ready",
    ])
  })

  it("keeps a home this run made, once", () => {
    expect(startArgs({ base: [], home: "/tmp/made", made: true, seed: null })).toEqual([
      "--home",
      "/tmp/made",
      "--keep",
    ])
    expect(startArgs({ base: ["--keep"], home: "/tmp/made", made: true, seed: null })).toEqual([
      "--keep",
      "--home",
      "/tmp/made",
    ])
  })

  it("starts again on a new home, never the one given, with the seed asked", () => {
    const given = firstStart(["--home", "/tmp/given", "--seed", "empty", "--pace", "0"])
    expect(startArgs(restartOf(given, "ready", null))).toEqual(["--pace", "0", "--seed", "ready"])
    expect(startArgs(restartOf(given, "ready", "/tmp/fresh"))).toEqual([
      "--pace",
      "0",
      "--home",
      "/tmp/fresh",
      "--keep",
      "--seed",
      "ready",
    ])
  })
})

describe("afterExit", () => {
  const restart = JSON.stringify({ seed: "ready" })
  const exit = {
    code: 1,
    signal: null,
    reloading: false,
    restart: null,
    watching: false,
    stopping: false,
  }

  it("starts it again on the seed a restart wrote", () => {
    expect(afterExit({ ...exit, code: RESTART_EXIT_CODE, restart })).toEqual({
      _tag: "Restart",
      seed: "ready",
    })
  })

  it("starts it again as it was when the run stopped it to reload", () => {
    expect(afterExit({ ...exit, code: null, reloading: true })).toEqual({ _tag: "Reload" })
  })

  it("stops on any other exit, and on a restart that names no seed", () => {
    expect(afterExit({ ...exit, code: 0, restart })).toEqual({ _tag: "Stop" })
    expect(afterExit(exit)).toEqual({ _tag: "Stop" })
    expect(afterExit({ ...exit, code: RESTART_EXIT_CODE })).toEqual({ _tag: "Stop" })
    expect(afterExit({ ...exit, code: RESTART_EXIT_CODE, restart: "{" })).toEqual({
      _tag: "Stop",
    })
  })

  it("waits for a change when it failed by itself while the run watches", () => {
    const watched = { ...exit, watching: true }
    expect(afterExit(watched)).toEqual({ _tag: "Wait" })
    expect(afterExit({ ...watched, code: RESTART_EXIT_CODE })).toEqual({ _tag: "Wait" })
    expect(afterExit({ ...watched, code: RESTART_EXIT_CODE, restart })).toEqual({
      _tag: "Restart",
      seed: "ready",
    })
    expect(afterExit({ ...watched, code: null, reloading: true })).toEqual({ _tag: "Reload" })
    // A crash: a heap out of memory aborts, the system kills it.
    for (const signal of ["SIGABRT", "SIGSEGV", "SIGKILL"]) {
      expect(afterExit({ ...watched, code: null, signal })).toEqual({ _tag: "Wait" })
    }
    expect(afterExit({ ...exit, code: null, signal: "SIGABRT" })).toEqual({ _tag: "Stop" })
  })

  it("stops a watched run whose server stopped well, or was stopped", () => {
    const watched = { ...exit, watching: true }
    expect(afterExit({ ...watched, code: 0 })).toEqual({ _tag: "Stop" })
    expect(afterExit({ ...watched, code: INTERRUPTED_EXIT_CODE })).toEqual({ _tag: "Stop" })
    // Killed by a signal that asks to stop, which this run did not send.
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      expect(afterExit({ ...watched, code: null, signal })).toEqual({ _tag: "Stop" })
    }
    // Asked to stop, the run starts nothing again, whatever its server did.
    expect(afterExit({ ...watched, stopping: true })).toEqual({ _tag: "Stop" })
    expect(afterExit({ ...watched, stopping: true, reloading: true })).toEqual({ _tag: "Stop" })
    expect(afterExit({ ...watched, stopping: true, code: RESTART_EXIT_CODE, restart })).toEqual({
      _tag: "Stop",
    })
  })
})

describe("restartSeedOf", () => {
  it("reads the seed, and nothing else", () => {
    expect(restartSeedOf('{"seed":"greeted"}\n')).toBe("greeted")
    for (const text of [null, "", "[]", "null", '{"seed":3}', '{"seed":""}', "{"]) {
      expect(restartSeedOf(text), String(text)).toBeNull()
    }
  })
})

describe("one sandbox of a project at a time", () => {
  const file = JSON.stringify({ webUrl: "http://localhost:9500", pid: 4242 })

  it("reads who wrote the run file", () => {
    expect(sandboxRunOf(file)).toEqual({ pid: 4242, webUrl: "http://localhost:9500" })
    for (const text of [null, "{", '{"pid":"4242"}', '{"pid":-1}', '{"pid":1.5}']) {
      expect(sandboxRunOf(text), String(text)).toBeNull()
    }
  })

  it("refuses while the recorded one runs, and writes over one whose writer is gone", () => {
    expect(runningSandbox(file, (pid) => pid === 4242)).toEqual({
      pid: 4242,
      webUrl: "http://localhost:9500",
    })
    expect(runningSandbox(file, () => false)).toBeNull()
    expect(runningSandbox(null, () => true)).toBeNull()
    expect(runningSandbox("not json", () => true)).toBeNull()
  })

  it("says which one runs, and what to do", () => {
    expect(
      alreadyRunning({ pid: 4242, webUrl: "http://localhost:9500" }, "/site/.daive-sandbox.json"),
    ).toBe(
      "A sandbox of this project already runs (pid 4242, http://localhost:9500): stop it first. If it is gone, remove /site/.daive-sandbox.json.",
    )
  })

  it("knows this process runs", () => {
    expect(isAlive(process.pid)).toBe(true)
  })
})

describe("claimRunFile", () => {
  const folders: Array<string> = []
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  })
  const fileIn = () => {
    const folder = mkdtempSync(join(tmpdir(), "daive-run-"))
    folders.push(folder)
    return join(folder, ".daive-sandbox.json")
  }
  const run = (pid: number) => JSON.stringify({ pid, webUrl: null })

  it("writes it when none is there, and refuses a second while the first runs", () => {
    const file = fileIn()
    expect(claimRunFile(file, run(10), 10, () => true)).toBeNull()
    expect(readFileSync(file, "utf8")).toBe(run(10))
    expect(claimRunFile(file, run(11), 11, (pid) => pid === 10)).toMatch(/already runs \(pid 10/)
    expect(readFileSync(file, "utf8")).toBe(run(10))
    expect(readdirSync(join(file, "..")).length).toBe(1)
  })

  it("replaces one whose writer is gone, or that cannot be read", () => {
    const file = fileIn()
    writeFileSync(file, run(10))
    expect(claimRunFile(file, run(11), 11, () => false)).toBeNull()
    expect(readFileSync(file, "utf8")).toBe(run(11))
    writeFileSync(file, "{")
    expect(claimRunFile(file, run(12), 12, () => false)).toBeNull()
    expect(readFileSync(file, "utf8")).toBe(run(12))
  })

  it("never removes the file another starter made after it was judged gone", () => {
    const file = fileIn()
    writeFileSync(file, run(10))
    // While this start judges the dead one, another replaces it with its own.
    const alive = (pid: number) => {
      if (pid === 10) writeFileSync(file, run(20))
      return pid === 20
    }
    expect(claimRunFile(file, run(11), 11, alive)).toMatch(/is starting/)
    expect(readFileSync(file, "utf8")).toBe(run(20))
  })
})

describe("launcherOwnedRefusal", () => {
  it("refuses the options the launcher sets itself, in either form", () => {
    expect(launcherOwnedRefusal(["--seed", "ready", "--keep"])).toBeNull()
    for (const given of [["--port", "9000"], ["--web-port=9001"], ["--web-dist", "/x"]]) {
      expect(launcherOwnedRefusal(given)).toMatch(/DAIVE_SANDBOX_SERVER_PORT/)
    }
  })

  it("refuses the pipe the launcher hands the access token on", () => {
    expect(launcherOwnedRefusal(["--access-pipe"])).toMatch(/access token itself/)
  })
})
