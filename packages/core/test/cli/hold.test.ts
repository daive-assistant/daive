import { type ChildProcess, spawn } from "node:child_process"
import { EventEmitter } from "node:events"
import { afterEach, describe, expect, it, vi } from "vitest"
import { hold, type Server, type ServerChannel, serverOf } from "../../src/cli/hold.ts"
import { INTERRUPTED_EXIT_CODE } from "../../src/cli/sandboxRun.ts"
import { type Batch, RELOAD_ANSWER_MS, type ReloadAsked } from "../../src/project/index.ts"

/** A server that stops at once with `code`. */
const exits = (code: number) => `process.exit(${code})`
/** A server that crashes at once: the system kills it. */
const CRASHES = `process.kill(process.pid, "SIGKILL")`
/**
 * A server that runs until it is stopped, then exits as an interrupted server does; it says
 * "ready" once it would.
 */
const RUNS = `process.on("SIGTERM", () => process.exit(${INTERRUPTED_EXIT_CODE})); setInterval(() => {}, 1000); console.log("ready")`

const children: Array<ChildProcess> = []
afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL")
})

/**
 * A run whose servers are small Node processes, each running the next of `scripts` (the last one
 * again once they are used up), asked to stop through its own signals.
 */
const runOf = (scripts: ReadonlyArray<string>, watching: boolean) => {
  const said: Array<string> = []
  const started: Array<ChildProcess> = []
  const ready = new Set<ChildProcess>()
  const signals = new EventEmitter()
  const serve = (): Server => {
    const script = scripts[Math.min(started.length, scripts.length - 1)] ?? RUNS
    const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"] })
    child.stdout?.on("data", () => ready.add(child))
    children.push(child)
    started.push(child)
    return serverOf(child, serve)
  }
  const run = hold(serve(), {
    watching,
    what: "The server",
    signals,
    say: (line) => said.push(line.trim()),
  })
  let closed = 0
  run.closing(() => {
    closed += 1
  })
  return {
    run,
    said,
    started,
    signals,
    closed: () => closed,
    /** Whether the `index`th server started is ready. */
    isReady: (index: number) => {
      const child = started[index]
      return child !== undefined && ready.has(child)
    },
  }
}

const settled = async (done: () => boolean) => {
  for (let tries = 0; tries < 200 && !done(); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return done()
}

const ended = (code: Promise<number>) => {
  let value: number | null = null
  void code.then((given) => {
    value = given
  })
  return () => value
}

const isRunning = (child: ChildProcess | undefined) =>
  child !== undefined && child.exitCode === null && child.signalCode === null

describe("a run that watches its sources", () => {
  it("outlives a server that fails, and starts it again at the next change", async () => {
    const { run, said, started, closed, isReady } = runOf([exits(1), RUNS, RUNS], true)
    const code = ended(run.code)
    expect(await settled(() => said.length > 0)).toBe(true)
    expect(said).toEqual([
      "The server stopped (code 1): it starts again at the next change of a source.",
    ])
    expect(started.length).toBe(1)
    run.changed("/project/src/server.ts changed")
    expect(said.at(-1)).toBe("The server starts again: /project/src/server.ts changed.")
    expect(started.length).toBe(2)
    expect(await settled(() => isReady(1))).toBe(true)
    // A change while it runs stops it, then starts it as it was.
    run.changed("/project/src/other.ts changed")
    expect(await settled(() => started.length === 3)).toBe(true)
    expect(started[1]?.exitCode).toBe(INTERRUPTED_EXIT_CODE)
    expect(await settled(() => isReady(2))).toBe(true)
    expect(isRunning(started[2])).toBe(true)
    expect(code()).toBeNull()
    expect(closed()).toBe(0)
  })

  it("outlives a server that crashes, and says how it stopped", async () => {
    const { run, said, started } = runOf([CRASHES, RUNS], true)
    const code = ended(run.code)
    expect(await settled(() => said.length > 0)).toBe(true)
    expect(said).toEqual([
      "The server stopped (SIGKILL): it starts again at the next change of a source.",
    ])
    run.changed("/project/src/server.ts changed")
    expect(started.length).toBe(2)
    expect(code()).toBeNull()
  })

  it("ends at once, and cleanly, when it is stopped while no server runs", async () => {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const { run, said, started, signals, closed } = runOf([exits(1)], true)
      expect(await settled(() => said.length > 0)).toBe(true)
      signals.emit(signal)
      expect(await run.code).toBe(INTERRUPTED_EXIT_CODE)
      expect(closed()).toBe(1)
      expect(started.length).toBe(1)
      // A change after it ended starts nothing.
      run.changed("/project/src/server.ts changed")
      expect(started.length).toBe(1)
    }
  })

  it("stops its server when it is stopped, and starts nothing again", async () => {
    const { run, started, signals, closed, isReady } = runOf([RUNS], true)
    expect(await settled(() => isReady(0))).toBe(true)
    signals.emit("SIGTERM")
    expect(await run.code).toBe(INTERRUPTED_EXIT_CODE)
    expect(started.length).toBe(1)
    expect(isRunning(started[0])).toBe(false)
    expect(closed()).toBe(1)
  })

  it("ends when its server stops well", async () => {
    const { run, said, closed } = runOf([exits(0)], true)
    expect(await run.code).toBe(0)
    expect(said).toEqual([])
    expect(closed()).toBe(1)
  })
})

describe("a run that ended", () => {
  it("closes at once what it is given to close after it ended", async () => {
    const { run, said, signals } = runOf([exits(1)], true)
    expect(await settled(() => said.length > 0)).toBe(true)
    signals.emit("SIGINT")
    expect(await run.code).toBe(INTERRUPTED_EXIT_CODE)
    // A web server still starting when the run was stopped.
    let closed = false
    run.closing(() => {
      closed = true
    })
    expect(await settled(() => closed)).toBe(true)
  })
})

describe("a run that does not watch", () => {
  it("ends when its server fails, with its code", async () => {
    const { run, said, started, closed } = runOf([exits(3)], false)
    expect(await run.code).toBe(3)
    expect(said).toEqual([])
    expect(started.length).toBe(1)
    expect(closed()).toBe(1)
  })
})

/** A server of the test, in this process: a channel it hears and answers on, killed by a flag. */
class FakeServer {
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  readonly sent: Array<ReloadAsked> = []
  readonly events = new EventEmitter()
  kill = (signal: NodeJS.Signals) => {
    this.signalCode = signal
    this.events.emit("exit", INTERRUPTED_EXIT_CODE, null)
    return true
  }
  on = (event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void) =>
    this.events.on(event, listener)
  readonly channel: ServerChannel = {
    send: (message) => {
      this.sent.push(message)
    },
    onMessage: (listener) => {
      this.events.on("message", listener)
    },
  }
  answer = (message: unknown) => this.events.emit("message", message)
}

/** A run whose servers are `FakeServer`s, watched, with a channel to each. */
const fakeRunOf = () => {
  const said: Array<string> = []
  const servers: Array<FakeServer> = []
  const serve = (): Server => {
    const server = new FakeServer()
    servers.push(server)
    return serverOf(server, serve, undefined, server.channel)
  }
  const run = hold(serve(), {
    watching: true,
    what: "The server",
    named: "Daive (dev)",
    signals: new EventEmitter(),
    say: (line) => said.push(line.trim()),
  })
  return { run, said, servers }
}

const reload = (id: string, ...files: ReadonlyArray<string>): Batch => ({
  _tag: "Reload",
  plugins: [{ id, files }],
})

describe("a watched server with a channel", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("is asked to reload a plugin, and kept running when it did", () => {
    const { run, said, servers } = fakeRunOf()
    run.batch(reload("hello", "src/server/index.ts"))
    const [server] = servers
    expect(server?.sent).toEqual([
      { v: 1, type: "reload", id: 1, plugins: [{ id: "hello", files: ["src/server/index.ts"] }] },
    ])
    server?.answer({
      v: 1,
      type: "reloaded",
      id: 1,
      outcomes: [{ plugin: "hello", outcome: "reloaded", line: "hello reloaded in 12 ms." }],
    })
    expect(said).toEqual(["Daive (dev): hello reloaded in 12 ms."])
    expect(servers.length).toBe(1)
    expect(server?.signalCode).toBeNull()
  })

  it("starts the server again when the answer asks for a restart", () => {
    const { run, said, servers } = fakeRunOf()
    run.batch(reload("agents", "src/server/index.ts"))
    servers[0]?.answer({
      v: 1,
      type: "reloaded",
      id: 1,
      outcomes: [{ plugin: "agents", outcome: "restart", line: "1 run of it is working (fix-ci)" }],
    })
    expect(said).toEqual(["The server starts again: 1 run of it is working (fix-ci)."])
    expect(servers[0]?.signalCode).toBe("SIGTERM")
    expect(servers.length).toBe(2)
  })

  it("starts the server again when it does not answer in time", () => {
    vi.useFakeTimers()
    const { run, said, servers } = fakeRunOf()
    run.batch(reload("hello", "src/server/index.ts"))
    vi.advanceTimersByTime(RELOAD_ANSWER_MS - 1)
    expect(servers.length).toBe(1)
    vi.advanceTimersByTime(1)
    expect(servers.length).toBe(2)
    expect(said.at(-1)).toMatch(
      /^The server starts again: hello \(src\/server\/index\.ts\) changed/,
    )
  })

  it("starts the server again on an answer it cannot read, and when the server asks", () => {
    const unread = fakeRunOf()
    unread.run.batch(reload("hello", "a.ts"))
    unread.servers[0]?.answer({ v: 9 })
    expect(unread.servers.length).toBe(2)
    const asked = fakeRunOf()
    asked.servers[0]?.answer({ v: 1, type: "restart", why: "100 reloads since it started" })
    expect(asked.said).toEqual(["The server starts again: 100 reloads since it started."])
    expect(asked.servers.length).toBe(2)
  })

  it("sends what changed during an ask together, once it is answered", () => {
    const { run, servers } = fakeRunOf()
    run.batch(reload("hello", "a.ts"))
    run.batch(reload("hello", "b.ts", "a.ts"))
    run.batch(reload("gitlab", "c.ts"))
    const server = servers[0]
    expect(server?.sent.length).toBe(1)
    server?.answer({
      v: 1,
      type: "reloaded",
      id: 1,
      outcomes: [{ plugin: "hello", outcome: "kept", line: "hello kept its previous version." }],
    })
    expect(server?.sent.at(-1)).toEqual({
      v: 1,
      type: "reload",
      id: 2,
      plugins: [
        { id: "hello", files: ["b.ts", "a.ts"] },
        { id: "gitlab", files: ["c.ts"] },
      ],
    })
    expect(servers.length).toBe(1)
  })

  it("starts again as before for a restart, and for a server without a channel", () => {
    const { run, servers } = fakeRunOf()
    run.batch({ _tag: "Restart", why: "/project/daive.config.ts changed" })
    expect(servers.length).toBe(2)
    expect(servers[0]?.sent).toEqual([])
    run.batch({ _tag: "None" })
    expect(servers.length).toBe(2)
  })
})
