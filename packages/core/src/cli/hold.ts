import { type AfterExit, afterExit, INTERRUPTED_EXIT_CODE } from "./sandboxRun.ts"

/** What a run uses of its server's process: a `ChildProcess`, started by `launch.ts` alone. */
export interface ServerProcess {
  readonly exitCode: number | null
  readonly signalCode: NodeJS.Signals | null
  readonly kill: (signal: NodeJS.Signals) => boolean
  readonly on: (
    event: "exit",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ) => unknown
}

/** A server this run started. */
export interface Server {
  readonly child: ServerProcess
  /** Whether the run stopped it to start it again as it was. */
  readonly reloading: () => boolean
  /** Stops it to start it again as it was (a change of a source). */
  readonly reload: () => void
  /** What its restart file says once it stopped, then removed: `null` when it wrote none. */
  readonly restart: () => string | null
  /** Starts the server that follows it: as it was, or on the new home a restart asks for. */
  readonly next: (after: Exclude<AfterExit, { readonly _tag: "Stop" | "Wait" }>) => Server
}

/** A server of `child`, started again by `next`, its restart file read by `restart`. */
export const serverOf = (
  child: ServerProcess,
  next: Server["next"],
  restart: () => string | null = () => null,
): Server => {
  let reloading = false
  return {
    child,
    reloading: () => reloading,
    reload: () => {
      reloading = true
      child.kill("SIGTERM")
    },
    restart,
    next,
  }
}

/** Where a run hears that it is asked to stop: the process, but in a test. */
interface Signals {
  readonly on: (signal: "SIGINT" | "SIGTERM", listener: () => void) => unknown
}

export interface HoldOptions {
  /**
   * Whether the run watches its sources: a server that fails by itself then waits for the next
   * change of a source, rather than end the run.
   */
  readonly watching: boolean
  /** What the run says its server is: "The server". */
  readonly what: string
  readonly signals?: Signals
  readonly say?: (line: string) => void
}

/**
 * Holds a run until its server stops for good (`afterExit`). `SIGTERM` and Ctrl-C stop everything
 * this run started: Ctrl-C reaches the whole process group, the server included, which the run
 * waits for rather than leave first. While no server runs (it failed, the run waits for a change),
 * the run ends at once.
 */
export const hold = (first: Server, options: HoldOptions) => {
  const { watching, what, signals = process, say = console.log } = options
  let current = first
  /** Whether the server stopped, failed, and the run waits for a change to start it again. */
  let waiting = false
  let stopping = false
  let ended = false
  let failure: number | null = null
  const closers: Array<() => unknown> = []
  const close = async (closer: () => unknown) => closer()
  let done: (code: number) => void = () => {}
  const code = new Promise<number>((resolve) => {
    done = resolve
  })
  const end = async (exit: number) => {
    if (ended) return
    ended = true
    await Promise.allSettled(closers.map(close))
    done(failure ?? exit)
  }
  const follow = (server: Server) => {
    current = server
    waiting = false
    server.child.on("exit", (exit, signal) => {
      const after = afterExit({
        code: exit,
        signal,
        reloading: server.reloading(),
        restart: server.restart(),
        watching,
        stopping,
      })
      switch (after._tag) {
        case "Stop":
          return void end(exit ?? 1)
        case "Wait":
          waiting = true
          return say(
            `\n${what} stopped (${exit === null ? signal : `code ${exit}`}): it starts again at the next change of a source.\n`,
          )
        default:
          return follow(server.next(after))
      }
    })
  }
  const stop = () => {
    stopping = true
    if (waiting) void end(INTERRUPTED_EXIT_CODE)
    else current.child.kill("SIGTERM")
  }
  follow(first)
  signals.on("SIGINT", stop)
  signals.on("SIGTERM", stop)
  return {
    code,
    /**
     * Gives what to close once the run ends: what is left would keep this process alive. Given once
     * the run ended (a web server that was still starting), it is closed at once.
     */
    closing: (closer: () => unknown) => {
      if (ended) void close(closer).catch(() => {})
      else closers.push(closer)
    },
    /**
     * Starts the server again, `why` ending the line that says so ("<path> changed"): the one that
     * runs stops first.
     */
    changed: (why: string) => {
      if (stopping) return
      const running = current.child.exitCode === null && current.child.signalCode === null
      if (!waiting && !running) return
      say(`\n${what} starts again: ${why}.\n`)
      if (waiting) follow(current.next({ _tag: "Reload" }))
      else current.reload()
    },
    /** Stops the run for something that went wrong beside its server. */
    fail: (message: string) => {
      console.error(message)
      failure = 1
      stop()
    },
  }
}
