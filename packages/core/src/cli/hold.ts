import {
  type Batch,
  RELOAD_ANSWER_MS,
  type ReloadAsked,
  type ReloadPlugins,
  toCommandOf,
} from "../project/index.ts"
import { restartWhyOf } from "./commands.ts"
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

/**
 * The IPC channel a watching run opened to its server (`stdio: [..., "ipc"]`): what it asks the
 * server to reload goes there, and what the server answers comes back.
 */
export interface ServerChannel {
  /** Sends `message`; `failed` is called when it could not leave (the server went away). */
  readonly send: (message: ReloadAsked, failed: () => void) => void
  /** Hears each message the server sends. */
  readonly onMessage: (listener: (message: unknown) => void) => void
}

/** A server this run started. */
export interface Server {
  readonly child: ServerProcess
  /** Its channel, when the run opened one: a watched server can reload a plugin. */
  readonly channel: ServerChannel | null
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
  channel: ServerChannel | null = null,
): Server => {
  let reloading = false
  return {
    child,
    channel,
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
  /** What the run's lines about a reload begin with: "Daive (dev)". */
  readonly named?: string
  readonly signals?: Signals
  readonly say?: (line: string) => void
}

/** `pending` with the plugins of `more` added, each once, its files each once. */
const merged = (pending: ReloadPlugins, more: ReloadPlugins): ReloadPlugins => {
  const files = new Map<string, Array<string>>()
  for (const { id, files: changed } of [...pending, ...more]) {
    const known = files.get(id) ?? []
    for (const file of changed) if (!known.includes(file)) known.push(file)
    files.set(id, known)
  }
  return [...files].map(([id, changed]) => ({ id, files: changed }))
}

/**
 * Holds a run until its server stops for good (`afterExit`). `SIGTERM` and Ctrl-C stop everything
 * this run started: Ctrl-C reaches the whole process group, the server included, which the run
 * waits for rather than leave first. While no server runs (it failed, the run waits for a change),
 * the run ends at once.
 *
 * A watched server with a channel is asked to reload the plugins a batch changed (`reload`), one
 * ask in flight: the batches that come meanwhile are sent together once it is answered. An answer
 * that says a plugin needs a restart, one that cannot be read, none within `RELOAD_ANSWER_MS`, or
 * the server's own ask (`RestartAsked`), starts it again, and says why.
 */
export const hold = (first: Server, options: HoldOptions) => {
  const { watching, what, named = "Daive", signals = process, say = console.log } = options
  let current = first
  /** Whether the server stopped, failed, and the run waits for a change to start it again. */
  let waiting = false
  let stopping = false
  let ended = false
  let failure: number | null = null
  /** The reload asked of the server now, waiting for its answer. */
  let asking: {
    readonly id: number
    readonly server: Server
    readonly timer: ReturnType<typeof setTimeout>
  } | null = null
  /** What changed while a reload was asked, sent once it is answered. */
  let pending: ReloadPlugins = []
  let asked = 0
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
  const forget = () => {
    if (asking !== null) clearTimeout(asking.timer)
    asking = null
    pending = []
  }

  const changed = (why: string) => {
    if (stopping) return
    const running = current.child.exitCode === null && current.child.signalCode === null
    if (!waiting && !running) return
    forget()
    say(`\n${what} starts again: ${why}.\n`)
    if (waiting) follow(current.next({ _tag: "Reload" }))
    else current.reload()
  }

  /** Asks the server that runs to reload `plugins`. */
  const ask = (plugins: ReloadPlugins) => {
    const server = current
    const channel = server.channel
    if (channel === null) return
    asked += 1
    const id = asked
    const why = restartWhyOf({ _tag: "Reload", plugins }) ?? "a plugin changed"
    asking = {
      id,
      server,
      timer: setTimeout(() => {
        if (asking?.id === id) changed(`${why}, and the server did not answer in time`)
      }, RELOAD_ANSWER_MS),
    }
    channel.send({ v: 1, type: "reload", id, plugins }, () => {
      if (asking?.id === id) changed(why)
    })
  }

  /** What the server `server` says on its channel. */
  const heard = (server: Server, message: unknown) => {
    if (server !== current || stopping) return
    const read = toCommandOf(message)
    if (read === null) return changed("the server's answer could not be read")
    if (read.type === "restart") return changed(read.why)
    if (read.id !== null && asking?.id === read.id) {
      clearTimeout(asking.timer)
      asking = null
    }
    for (const { outcome, line } of read.outcomes) {
      if (outcome !== "restart") say(`${named}: ${line}`)
    }
    const restart = read.outcomes.find(({ outcome }) => outcome === "restart")
    if (restart !== undefined) return changed(restart.line)
    if (asking === null && pending.length > 0) {
      const next = pending
      pending = []
      ask(next)
    }
  }

  const follow = (server: Server) => {
    current = server
    waiting = false
    server.channel?.onMessage((message) => heard(server, message))
    server.child.on("exit", (exit, signal) => {
      if (asking?.server === server) forget()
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
    forget()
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
    changed,
    /**
     * What a batch of changed sources makes of the server: nothing, a restart, or the plugins it
     * changed reloaded by the server that runs, when it has a channel; a server without one, or
     * stopped (it waits for a change), starts again as before.
     */
    batch: (batch: Batch) => {
      if (stopping || batch._tag === "None") return
      if (batch._tag === "Restart") return changed(batch.why)
      const running = current.child.exitCode === null && current.child.signalCode === null
      if (waiting || !running || current.channel === null) {
        return changed(restartWhyOf(batch) ?? "a plugin changed")
      }
      if (asking !== null) {
        pending = merged(pending, batch.plugins)
        return
      }
      ask(batch.plugins)
    },
    /** Stops the run for something that went wrong beside its server. */
    fail: (message: string) => {
      console.error(message)
      failure = 1
      stop()
    },
  }
}
