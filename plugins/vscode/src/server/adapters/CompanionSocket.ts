import { randomBytes } from "node:crypto"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createServer, type Server, type Socket } from "node:net"
import { tmpdir, userInfo } from "node:os"
import { join } from "node:path"
import { PluginContext } from "@daive/sdk/server"
import { Context, Effect, FiberSet, Layer, Option, Schema, type Scope } from "effect"
import {
  COMPANION_LINE_MAX,
  COMPANION_PROTOCOL,
  FromEditor,
  ToEditor,
} from "../../shared/companion.ts"
import {
  isPrivateMode,
  projectNameOf,
  RENDEZVOUS_ID,
  type RendezvousFile,
  rendezvousOf,
  type SocketName,
  socketOf,
} from "../domain/rendezvous.ts"

/** How often the rendezvous is checked, made again when it is gone, and rid of dead Daives. */
const UPKEEP_EVERY = "10 minutes"

/** One window's connection, as `Companions` holds it. */
export interface CompanionConnection {
  readonly id: number
  /** Sends a message; nothing once closed. */
  readonly send: (message: ToEditor) => Effect.Effect<void>
  /** Closes it, after what was sent. */
  readonly close: Effect.Effect<void>
}

/** What `Companions` does with each connection. */
export interface CompanionHandler {
  /** Each message of a connection, decoded, in order: a `Hello` of a protocol spoken first. */
  readonly message: (connection: CompanionConnection, message: FromEditor) => Effect.Effect<void>
  /** Once a connection closed, whoever closed it. */
  readonly closed: (connection: CompanionConnection) => Effect.Effect<void>
}

/** The socket windows of VS Code reach this Daive on, and the rendezvous that says where it is. */
export class CompanionSocket extends Context.Service<
  CompanionSocket,
  {
    /** The folder of the rendezvous. */
    readonly rendezvous: string
    /** The project this Daive works on, as the rendezvous and the welcome say it. */
    readonly project: string
    /**
     * The path of the socket `name` in this Daive's own folder of the rendezvous (`<rdv>/<8 hex>/`),
     * which `serve` makes: `editor.sock` and `ipc.sock` are code-server's.
     */
    readonly socketPath: (name: SocketName) => string
    /** Listens until the scope closes; nothing when the rendezvous is not mine alone. */
    readonly serve: (handler: CompanionHandler) => Effect.Effect<void, never, Scope.Scope>
  }
>()("vscode/CompanionSocket") {
  static readonly layer = Layer.effect(
    CompanionSocket,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const uid = userInfo().uid
      const rendezvous = rendezvousOf(tmpdir(), uid, context.mode, context.dataDirectory)
      const project = projectNameOf(context.mode, context.authoredDirectory)
      const id = randomBytes(4).toString("hex")
      return CompanionSocket.of({
        rendezvous,
        project,
        socketPath: (name) => socketOf(rendezvous, id, name),
        serve: Effect.fn("vscode.CompanionSocket.serve")(function* (handler) {
          yield* serve({ rendezvous, id, uid, project, handler })
        }),
      })
    }),
  )
}

/** Whether `folder` is mine alone: a folder, not a link, opened to nobody else. */
const isMine = (folder: string, uid: number): boolean => {
  try {
    const stat = lstatSync(folder)
    return stat.isDirectory() && stat.uid === uid && isPrivateMode(stat.mode)
  } catch {
    return false
  }
}

/** Makes `folder` (`0700`) when it is not there; whether it is now mine alone. */
const ensureFolder = (folder: string, uid: number): boolean => {
  try {
    mkdirSync(folder, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") return false
  }
  return isMine(folder, uid)
}

/** Writes `file` (`0600`) beside it first, then moves it over: a reader never sees half. */
const writePrivately = (file: string, text: string) => {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, text, { mode: 0o600 })
  renameSync(temporary, file)
}

/** Whether the process `pid` still runs. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Removes from `rendezvous` what Daives whose process is gone left there, never `own`. */
const removeDead = (rendezvous: string, own: string) => {
  let names: ReadonlyArray<string> = []
  try {
    names = readdirSync(rendezvous)
  } catch {
    return
  }
  for (const name of names) {
    const id = name.replace(/\.json$/, "")
    if (!name.endsWith(".json") || !RENDEZVOUS_ID.test(id) || id === own) continue
    try {
      const file = JSON.parse(
        readFileSync(join(rendezvous, name), "utf8"),
      ) as Partial<RendezvousFile>
      if (typeof file.pid === "number" && alive(file.pid)) continue
    } catch {
      // Unreadable: a Daive that died writing it.
    }
    rmSync(join(rendezvous, name), { force: true })
    rmSync(join(rendezvous, id), { recursive: true, force: true })
  }
}

/** Cuts what a socket reads into lines of `COMPANION_LINE_MAX` bytes at most; `null` past it. */
const lineReader = () => {
  let pending: Array<Buffer> = []
  let size = 0
  return (chunk: Buffer): ReadonlyArray<string> | null => {
    const lines: Array<string> = []
    let start = 0
    for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, at)
      if (size + piece.length > COMPANION_LINE_MAX) return null
      lines.push(Buffer.concat([...pending, piece]).toString("utf8"))
      pending = []
      size = 0
      start = at + 1
    }
    const rest = chunk.subarray(start)
    if (size + rest.length > COMPANION_LINE_MAX) return null
    if (rest.length > 0) {
      pending.push(rest)
      size += rest.length
    }
    return lines
  }
}

const decodeFromEditor = Schema.decodeUnknownOption(FromEditor)
const encodeToEditor = Schema.encodeSync(ToEditor)

/** What a line read as: a message, a `Hello` of another protocol, or nothing this Daive knows. */
type Read =
  | { readonly _tag: "Message"; readonly message: FromEditor }
  | { readonly _tag: "OtherProtocol" }
  | { readonly _tag: "Unknown" }

const readLine = (line: string): Read => {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return { _tag: "Unknown" }
  }
  const hello =
    typeof value === "object" &&
    value !== null &&
    (value as { readonly _tag?: unknown })._tag === "Hello"
  if (hello && (value as { readonly v?: unknown }).v !== COMPANION_PROTOCOL) {
    return { _tag: "OtherProtocol" }
  }
  const message = decodeFromEditor(value)
  return Option.isSome(message) ? { _tag: "Message", message: message.value } : { _tag: "Unknown" }
}

const serve = Effect.fnUntraced(function* (options: {
  readonly rendezvous: string
  readonly id: string
  readonly uid: number
  readonly project: string
  readonly handler: CompanionHandler
}) {
  const { rendezvous, id, uid, project, handler } = options
  const folder = join(rendezvous, id)
  const socketPath = socketOf(rendezvous, id, "companion.sock")
  const file = join(rendezvous, `${id}.json`)
  const content: RendezvousFile = { version: 1, pid: process.pid, project, socket: socketPath }
  const run = yield* FiberSet.makeRuntimePromise<never>()
  const sockets = new Set<Socket>()
  let next = 0
  let server: Server | null = null

  const accept = (connection: Socket) => {
    sockets.add(connection)
    const read = lineReader()
    const link: CompanionConnection = {
      id: next++,
      send: (message) =>
        Effect.sync(() => {
          if (!connection.destroyed && connection.writable) {
            connection.write(`${JSON.stringify(encodeToEditor(message))}\n`)
          }
        }),
      close: Effect.sync(() => {
        connection.end()
      }),
    }
    const handle = (item: Read) =>
      item._tag === "OtherProtocol"
        ? Effect.andThen(link.send({ _tag: "Bye", reason: "version" }), link.close)
        : item._tag === "Message"
          ? handler.message(link, item.message)
          : Effect.void
    // Its messages, one after the other; then it is told closed.
    let chain: Promise<unknown> = Promise.resolve()
    const then = (effect: Effect.Effect<void>) => {
      chain = chain.then(() => run(effect)).catch(() => undefined)
    }
    connection.on("data", (chunk: Buffer) => {
      const lines = read(chunk)
      if (lines === null) {
        connection.destroy()
        return
      }
      for (const line of lines) if (line.trim() !== "") then(handle(readLine(line)))
    })
    connection.on("error", () => connection.destroy())
    connection.on("close", () => {
      sockets.delete(connection)
      then(handler.closed(link))
    })
  }

  const listen = Effect.callback<boolean>((resume) => {
    const made = createServer(accept)
    made.once("error", () => resume(Effect.succeed(false)))
    made.listen(socketPath, () => {
      try {
        chmodSync(socketPath, 0o600)
        server = made
        resume(Effect.succeed(true))
      } catch {
        made.close()
        resume(Effect.succeed(false))
      }
    })
  })

  const stop = Effect.callback<void>((resume) => {
    const running = server
    server = null
    for (const one of sockets) one.destroy()
    if (running === null) return resume(Effect.void)
    running.close(() => resume(Effect.void))
  })

  /** The rendezvous as it must be: the folders, the socket listening, the file. */
  const upkeep = Effect.gen(function* () {
    if (!ensureFolder(rendezvous, uid)) {
      yield* Effect.logWarning(`vscode: the rendezvous ${rendezvous} is not mine alone: no socket`)
      return
    }
    removeDead(rendezvous, id)
    if (!ensureFolder(folder, uid)) return
    if (server === null || !existsSync(socketPath)) {
      yield* stop
      rmSync(socketPath, { force: true })
      if (!(yield* listen)) {
        yield* Effect.logWarning(`vscode: no socket at ${socketPath}`)
        return
      }
    }
    if (!existsSync(file)) writePrivately(file, `${JSON.stringify(content)}\n`)
  }).pipe(Effect.catchCause((cause) => Effect.logWarning("vscode: the rendezvous", cause)))

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* stop
      rmSync(file, { force: true })
      rmSync(folder, { recursive: true, force: true })
    }).pipe(Effect.ignore),
  )
  yield* upkeep
  yield* Effect.forkScoped(Effect.forever(Effect.andThen(Effect.sleep(UPKEEP_EVERY), upkeep)))
})
