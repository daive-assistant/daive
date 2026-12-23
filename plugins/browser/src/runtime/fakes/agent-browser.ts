/**
 * The sandbox's agent-browser: no browser and no network but the sandbox's own shop. It takes the
 * commands Daive sends (`batch` on its standard input, `close`), answers as the real one does, and
 * like it keeps one detached process per session, reached by a Unix socket.
 */

import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createConnection, createServer } from "node:net"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  HOST_HEADER,
  PAGE_TYPE,
  type PageNode,
  type PageTree,
  THEATRE_FILE,
  THEATRE_HOSTS,
} from "./page.ts"
import { boxOf, drawn, pictureStream } from "./stream.ts"

type Command = ReadonlyArray<string>
interface Reply {
  readonly command: Command
  readonly success: boolean
  readonly error: string | null
  readonly result: unknown
}

const INTERACTIVE = new Set(["button", "link", "textbox", "checkbox", "radio", "combobox"])
const NAMED = new Set([...INTERACTIVE, "heading"])

const sockets = process.env.AGENT_BROWSER_SOCKET_DIR ?? "/tmp/daive-fake-browser"
const namespace = process.env.AGENT_BROWSER_NAMESPACE ?? "fake"
const socketOf = (session: string) => join(sockets, `${namespace}-${session}.sock`)

// ── The process that holds one browser ──

const serve = async (path: string) => {
  let history: string[] = ["about:blank"]
  let at = 0
  let page: PageTree = { title: "", nodes: [] }
  let dialog: PageTree["dialog"] | null = null
  let fields: Record<string, string> = {}
  /** By element of the document: its reference, never given twice. */
  let refs = new Map<string, string>()
  let lastRef = 0

  const theatre = (): string => {
    const file = join(process.env.HOME ?? "", THEATRE_FILE)
    return (JSON.parse(readFileSync(file, "utf8")) as { url: string }).url
  }

  const show = (next: PageTree) => {
    page = next
    dialog = next.dialog ?? null
    fields = {}
    for (const node of next.nodes) {
      if (node.field !== undefined) fields[node.field] = node.value ?? ""
    }
  }

  const fetchPage = async (url: string, body?: unknown): Promise<PageTree> => {
    const asked = new URL(url)
    const local =
      asked.hostname === "localhost" ||
      asked.hostname.endsWith(".localhost") ||
      asked.hostname === "[::1]" ||
      asked.hostname.startsWith("127.")
    const played = THEATRE_HOSTS.includes(asked.hostname)
    if (!local && !played) throw new Error(`net::ERR_NAME_NOT_RESOLVED at ${url}`)
    // A theatre host, and a `*.localhost` name, are the sandbox's shop.
    const to =
      played || asked.hostname.endsWith(".localhost")
        ? new URL(`${asked.pathname}${asked.search}`, theatre())
        : asked
    const response = await fetch(to, {
      headers: {
        accept: PAGE_TYPE,
        [HOST_HEADER]: asked.hostname,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!(response.headers.get("content-type") ?? "").startsWith(PAGE_TYPE)) {
      return { title: "", nodes: [{ role: "StaticText", name: await response.text() }] }
    }
    return (await response.json()) as PageTree
  }

  const current = () => history[at] ?? "about:blank"

  const navigate = async (url: string) => {
    const next = url === "about:blank" ? { title: "", nodes: [] } : await fetchPage(url)
    refs = new Map()
    show(next)
  }

  const go = async (url: string) => {
    await navigate(url)
    history = [...history.slice(0, at + 1), url]
    at = history.length - 1
  }

  /** A live page as it is now; what I typed in it stays. */
  const refresh = async () => {
    if (page.live !== true) return
    page = await fetchPage(current())
  }

  /**
   * The elements of the page with their references, given as they are first seen. An element keeps
   * its own when its name changes, as in a real document.
   */
  const elements = (): ReadonlyArray<{ ref: string | null; node: PageNode }> => {
    const seen = new Map<string, number>()
    return page.nodes.map((node) => {
      if (!NAMED.has(node.role)) return { ref: null, node }
      const nth = seen.get(node.role) ?? 0
      seen.set(node.role, nth + 1)
      const key = `${node.role}\n${nth}`
      const ref = refs.get(key) ?? `e${++lastRef}`
      refs.set(key, ref)
      return { ref, node }
    })
  }

  const snapshot = (interactive: boolean) => {
    const rows = elements().filter(({ node }) => !interactive || NAMED.has(node.role))
    const lines = rows.map(({ ref, node }) => {
      const value = node.role === "textbox" ? (fields[node.field ?? ""] ?? "") : (node.value ?? "")
      const mark = ref === null ? "" : ` [ref=${ref}]`
      return `- ${node.role} "${node.name}"${mark}${value === "" ? "" : `: ${value}`}`
    })
    return {
      snapshot: lines.join("\n"),
      origin: current(),
      refs: Object.fromEntries(
        rows.flatMap(({ ref, node }) =>
          ref === null ? [] : [[ref, { role: node.role, name: node.name }]],
        ),
      ),
    }
  }

  const elementOf = (ref: string): PageNode => {
    const found = elements().find((element) => `@${element.ref}` === ref)
    if (found === undefined) throw new Error(`Unknown ref: ${ref.slice(1)}`)
    return found.node
  }

  const press = async (node: PageNode) => {
    if (node.href !== undefined) return go(new URL(node.href, current()).href)
    if (node.post !== undefined) {
      const url = new URL(node.post, current()).href
      show(await fetchPage(url, fields))
    }
    if (node.role === "checkbox" && node.field !== undefined) {
      fields[node.field] = fields[node.field] === "on" ? "" : "on"
    }
  }

  /** The field my keys go to, by its name. */
  let focused: string | null = null
  const within = (node: PageNode, x: number, y: number) => {
    const box = boxOf(page.nodes, node)
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  }

  /** What I do on the page, as the real stream takes it: a click, or a key in a field. */
  const act = async (message: Readonly<Record<string, unknown>>) => {
    if (dialog != null) return
    if (message.eventType === "mousePressed") {
      const node = page.nodes.find(
        (one) => INTERACTIVE.has(one.role) && within(one, Number(message.x), Number(message.y)),
      )
      focused = node?.role === "textbox" ? (node.field ?? null) : null
      if (node !== undefined && node.role !== "textbox") await press(node)
      return
    }
    if (message.eventType !== "keyDown" || focused === null) return
    const value = fields[focused] ?? ""
    if (message.key === "Backspace") fields[focused] = value.slice(0, -1)
    else if (message.key === "Enter") {
      const send = page.nodes.find((one) => one.post !== undefined)
      if (send !== undefined) await press(send)
    } else if (typeof message.text === "string") fields[focused] = value + message.text
  }

  /** One batch or input at a time, in order. */
  let queue: Promise<unknown> = Promise.resolve()
  const pictures = await pictureStream(
    () => drawn(current(), page.nodes, fields),
    (message) => {
      queue = queue.then(async () => {
        await act(message).catch(() => {})
        pictures.push()
      })
    },
  )

  const run = async (command: Command): Promise<unknown> => {
    const [name, first = "", ...rest] = command
    if (dialog != null && name !== "dialog" && name !== "close" && name !== "get") {
      throw new Error("A dialog is blocking the page. Answer it first.")
    }
    switch (name) {
      case "open":
        await go(first)
        return { url: current(), title: page.title }
      case "stream":
        return { enabled: true, connected: true, port: pictures.port, screencasting: true }
      case "get": {
        if (first !== "box") {
          return first === "title" ? { title: page.title } : { url: current() }
        }
        return boxOf(page.nodes, elementOf(rest[0] ?? ""))
      }
      case "snapshot":
        return snapshot(first === "-i")
      case "reload":
        await navigate(current())
        return { url: current() }
      case "back":
      case "forward":
        at = Math.min(Math.max(at + (name === "back" ? -1 : 1), 0), history.length - 1)
        await navigate(current())
        return { url: current() }
      case "scroll":
        return { scrolled: true, x: 0, y: 0 }
      case "wait": {
        if (first !== "--text") {
          await new Promise((done) => setTimeout(done, Math.min(Number(first), 500)))
          return { waited: first }
        }
        const text = rest.join(" ")
        if (page.nodes.some((node) => node.name.includes(text))) return { waited: text }
        throw new Error("Wait timed out after 25000ms")
      }
      case "click":
      case "dblclick":
        await press(elementOf(first))
        return { clicked: first }
      case "fill": {
        const node = elementOf(first)
        if (node.role !== "textbox" || node.field === undefined) {
          throw new Error("Element is not editable")
        }
        fields[node.field] = rest.join(" ")
        return { filled: first }
      }
      case "select": {
        const node = elementOf(first)
        if (node.field !== undefined) fields[node.field] = rest.join(",")
        return { selected: rest }
      }
      case "check":
      case "uncheck": {
        const node = elementOf(first)
        if (node.field !== undefined) fields[node.field] = name === "check" ? "on" : ""
        return { checked: name === "check" }
      }
      case "press":
        return { pressed: first }
      case "dialog":
        if (first === "status") {
          return dialog == null
            ? { hasDialog: false }
            : { hasDialog: true, type: dialog.type, message: dialog.message }
        }
        if (dialog == null) throw new Error("No dialog is open")
        dialog = null
        return { handled: first }
      case "screenshot":
        mkdirSync(dirname(first), { recursive: true })
        // A JPEG's first and last bytes: an image nothing needs to decode here.
        writeFileSync(first, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
        return { path: first }
      case "console":
        return { messages: page.console ?? [] }
      case "errors":
        return { errors: (page.errors ?? []).map((text) => ({ text })) }
      case "network":
        return {
          requests: (page.requests ?? []).map((request) => ({
            ...request,
            url: new URL(request.url, current()).href,
          })),
        }
      default:
        throw new Error(`Unknown command: ${name}`)
    }
  }

  const idle = Number(process.env.AGENT_BROWSER_IDLE_TIMEOUT_MS ?? 0)
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    rmSync(path, { force: true })
    process.exit(0)
  }
  const rest = () => {
    clearTimeout(timer)
    if (idle > 0) timer = setTimeout(stop, idle)
  }

  const server = createServer((socket) => {
    let read = ""
    socket.on("data", (chunk) => {
      read += chunk.toString("utf8")
      if (!read.includes("\n")) return
      const commands = JSON.parse(read.slice(0, read.indexOf("\n"))) as ReadonlyArray<Command>
      read = ""
      queue = queue.then(async () => {
        await refresh().catch(() => {})
        const replies: Reply[] = []
        let closing = false
        for (const command of commands) {
          if (command[0] === "close") {
            closing = true
            replies.push({ command, success: true, error: null, result: { closed: true } })
            continue
          }
          try {
            const result = await run(command)
            replies.push({ command, success: true, error: null, result })
          } catch (error) {
            const why = error instanceof Error ? error.message : String(error)
            replies.push({ command, success: false, error: why, result: null })
          }
        }
        pictures.push()
        socket.end(JSON.stringify(replies), () => {
          if (closing) stop()
        })
        rest()
      })
    })
  })
  rmSync(path, { force: true })
  server.listen(path)
  process.on("SIGTERM", stop)
  rest()
}

// ── The command ──

/** The replies of the browser listening at `path`, `null` when none does. */
const ask = (path: string, commands: ReadonlyArray<Command>): Promise<string | null> =>
  new Promise((done) => {
    const socket = createConnection(path)
    let read = ""
    socket.on("connect", () => socket.write(`${JSON.stringify(commands)}\n`))
    socket.on("data", (chunk) => {
      read += chunk.toString("utf8")
    })
    socket.on("end", () => done(read))
    socket.on("error", () => done(null))
  })

const start = async (session: string) => {
  mkdirSync(sockets, { recursive: true })
  const path = socketOf(session)
  spawn(process.execPath, [fileURLToPath(import.meta.url), "--serve", path], {
    detached: true,
    stdio: "ignore",
    env: process.env,
  }).unref()
  for (let tries = 0; tries < 200 && !existsSync(path); tries++) {
    await new Promise((done) => setTimeout(done, 25))
  }
}

const stdin = async () => {
  let read = ""
  for await (const chunk of process.stdin) read += chunk
  return read
}

const main = async (args: ReadonlyArray<string>) => {
  if (args[0] === "--serve") return await serve(args[1] ?? "")
  const named = args.indexOf("--session")
  const session = named === -1 ? "default" : (args[named + 1] ?? "default")
  if (args.includes("close") && args.includes("--all")) {
    const own = existsSync(sockets)
      ? readdirSync(sockets).filter((name) => name.startsWith(`${namespace}-`))
      : []
    for (const name of own) {
      const path = join(sockets, name)
      // One whose process died leaves its socket.
      if ((await ask(path, [["close"]])) === null) rmSync(path, { force: true })
    }
    return
  }
  if (args.at(-1) !== "batch") {
    process.stderr.write(`Unknown command: ${args.join(" ")}\n`)
    process.exitCode = 1
    return
  }
  const commands = JSON.parse(await stdin()) as ReadonlyArray<Command>
  const path = socketOf(session)
  let replies = await ask(path, commands)
  if (replies === null) {
    // `close` starts nothing.
    if (commands.every((command) => command[0] === "close")) {
      process.stdout.write("[]")
      return
    }
    await start(session)
    replies = await ask(path, commands)
  }
  process.stdout.write(replies ?? "The fake browser did not start.")
}

await main(process.argv.slice(2))
