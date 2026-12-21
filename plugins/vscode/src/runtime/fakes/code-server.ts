/**
 * The sandbox's `code-server` (`clis`): it stands for VS Code served to a browser, never the real
 * one. `--version` answers as code-server does. `--install-extension <vsix>` unpacks the package
 * (our real one) into `--extensions-dir`. Started with `--socket <path>`, it serves on that Unix
 * socket: `/healthz`; a page of `?folder=` that lists the folder, shows the file the window has open
 * and its marks (what the fake extension host says), a selection field and a count of its loads;
 * each page that opens its WebSocket starts a fake extension host (`extensionHost.ts`) on the
 * folder, with this program's environment (`DAIVE_COMPANION_DIR`, `DAIVE_COMPANION_BESIDE`), stopped
 * when the WebSocket closes. It stops with its group, as Daive stops it.
 *
 * In `<user-home>` (its `HOME`): `code-server.jsonl` says what it did, one JSON object a line (its
 * start with its pid and environment, each page load, each extension host); `.code-server-crash`
 * (the cue `editor-crashes`) makes it end at once, badly; `.code-server-gone` (the cue
 * `code-server-gone`) makes it end, and every later call fail as a program that is not there; and
 * `.daive-real-code-server` (the cue `real-code-server`, for the author's own trial) names a real
 * code-server that runs in its place, with the same arguments.
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { Duplex } from "node:stream"
import { fileURLToPath } from "node:url"

/** What `code-server --version` prints: its version, its commit, the Code it ships. */
const VERSION = "4.151.0 0000000000000000000000000000000000000000 with Code 1.151.0"

const LOG = join(homedir(), "code-server.jsonl")
const CRASH = join(homedir(), ".code-server-crash")
const GONE = join(homedir(), ".code-server-gone")
const REAL = join(homedir(), ".daive-real-code-server")
/** What the fake extension host says it did. */
const HOST_LOG = join(homedir(), "extension-host.jsonl")
/** What a test or the page asks of the fake extension host. */
const HOST_COMMANDS = join(homedir(), "extension-host-commands.jsonl")
/** The folder the package unpacks to, in `--extensions-dir`. */
const EXTENSION = "daive.daive-companion-1.0.0"

const log = (event: Readonly<Record<string, unknown>>) =>
  appendFileSync(LOG, `${JSON.stringify({ at: Date.now(), pid: process.pid, ...event })}\n`)

const args = process.argv.slice(2)
const option = (name: string): string | undefined => {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}

/** The entries of a zip without compression (a `.vsix`), by name. */
const unzip = (bytes: Buffer): ReadonlyMap<string, Buffer> => {
  const entries = new Map<string, Buffer>()
  let end = bytes.length - 22
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error("not a zip")
  const count = bytes.readUInt16LE(end + 10)
  let at = bytes.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const method = bytes.readUInt16LE(at + 10)
    const size = bytes.readUInt32LE(at + 20)
    const nameLength = bytes.readUInt16LE(at + 28)
    const extraLength = bytes.readUInt16LE(at + 30)
    const commentLength = bytes.readUInt16LE(at + 32)
    const offset = bytes.readUInt32LE(at + 42)
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString("utf8")
    if (method !== 0) throw new Error(`compressed entry: ${name}`)
    const local = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28)
    entries.set(name, bytes.subarray(local, local + size))
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

const install = (vsix: string, extensions: string) => {
  const target = join(extensions, EXTENSION)
  rmSync(target, { recursive: true, force: true })
  for (const [name, data] of unzip(readFileSync(vsix))) {
    if (!name.startsWith("extension/") || name.endsWith("/")) continue
    const file = join(target, name.slice("extension/".length))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }
  log({ event: "installed", vsix })
}

/** HTML of text. */
const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char,
  )

/** The lines of a JSON-lines file, each read; nothing when it is not there. */
const linesOf = (file: string): ReadonlyArray<Record<string, unknown>> => {
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Record<string, unknown>]
      } catch {
        return []
      }
    })
}

/** What the fake extension host of `folder` shows now: its file, and the marks on it. */
const shownIn = (folder: string) => {
  const events = linesOf(HOST_LOG).filter((event) => event.folder === folder)
  const file = events.filter((event) => event.event === "shown").at(-1)?.file ?? null
  const marks =
    events.filter((event) => event.event === "decorated" && event.file === file).at(-1)?.marks ?? []
  return { file, marks }
}

/** How many times the page of each folder was loaded. */
const loads = new Map<string, number>()

/** The page of `folder`: what a test and the author look at, in place of VS Code. */
const pageOf = (folder: string, load: number): string => {
  let entries: ReadonlyArray<string> = []
  try {
    entries = readdirSync(folder).toSorted()
  } catch {
    entries = []
  }
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>code-server (sandbox)</title>
<style>
  :root { color-scheme: light dark; font: 13px ui-monospace, monospace; }
  body { margin: 0; display: grid; grid-template-columns: 180px 1fr; height: 100vh; }
  nav { border-right: 1px solid #8884; padding: 8px; overflow: auto; }
  main { padding: 8px; overflow: auto; }
  .mark { border-left: 2px solid #3a8; padding-left: 6px; margin: 2px 0; }
</style></head>
<body>
<nav><strong>EXPLORER</strong><ul>${entries.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul></nav>
<main>
  <p>Fake code-server · <span id="folder">${escapeHtml(folder)}</span> · loads: <span id="loads">${load}</span></p>
  <p>Open: <span id="file">…</span></p>
  <div id="marks"></div>
  <label>Selection (lines) <input id="selection" placeholder="41-43"></label>
  <button id="mention">Add to my message (⌥D)</button>
</main>
<script>
  const folder = ${JSON.stringify(folder)};
  const socket = new WebSocket(location.href.replace(/^http/, "ws"));
  const ask = (asked) => fetch("./ask", { method: "POST", body: JSON.stringify({ folder, ...asked }) });
  document.getElementById("mention").onclick = () => {
    const from = Number.parseInt(document.getElementById("selection").value, 10);
    if (Number.isFinite(from)) ask({ cursor: from });
    ask({ command: "daive.mention" });
  };
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "e") {
      event.preventDefault();
      ask({ command: "daive.back" });
    }
  });
  const look = async () => {
    const shown = await (await fetch("./shown?folder=" + encodeURIComponent(folder))).json();
    document.getElementById("file").textContent = shown.file ?? "nothing";
    document.getElementById("marks").innerHTML = "";
    for (const mark of shown.marks) {
      const line = document.createElement("div");
      line.className = "mark";
      line.textContent = mark.from + "-" + mark.to + (mark.text ? " · " + mark.text : "");
      document.getElementById("marks").append(line);
    }
  };
  setInterval(look, 1000);
  look();
</script>
</body></html>
`
}

/** The fake extension hosts of the open pages, by WebSocket. */
const hosts = new Set<ReturnType<typeof spawn>>()

/** Starts a fake extension host on `folder`, stopped with the page's WebSocket. */
const startHost = (folder: string, extensions: string, socket: Duplex) => {
  const extension = join(extensions, EXTENSION)
  if (!existsSync(join(extension, "extension.cjs"))) return
  const own = fileURLToPath(import.meta.url)
  const program = join(dirname(own), `extensionHost${own.slice(own.lastIndexOf("."))}`)
  const host = spawn(process.execPath, [program, "--extension", extension, "--folder", folder], {
    stdio: "ignore",
    env: process.env,
  })
  hosts.add(host)
  log({ event: "host", folder, host: host.pid })
  const stop = () => {
    hosts.delete(host)
    host.kill("SIGTERM")
  }
  socket.on("close", stop)
  socket.on("error", stop)
}

/** Answers a WebSocket's opening handshake; it then stays open, saying nothing. */
const acceptWebSocket = (request: IncomingMessage, socket: Duplex): boolean => {
  const key = request.headers["sec-websocket-key"]
  if (typeof key !== "string") return false
  const accept = createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC11B85`)
    .digest("base64")
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
  // A close frame from the page closes it.
  socket.on("data", (chunk: Buffer) => {
    if (((chunk[0] ?? 0) & 0x0f) === 0x8) socket.end()
  })
  return true
}

const readBody = (request: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    let body = ""
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf8")
    })
    request.on("end", () => resolve(body))
  })

const serve = (socketPath: string, extensions: string) => {
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://code-server")
    if (url.pathname === "/healthz") {
      response.writeHead(200, { "content-type": "application/json" })
      response.end('{"status":"alive"}')
      return
    }
    if (url.pathname === "/shown") {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify(shownIn(url.searchParams.get("folder") ?? "")))
      return
    }
    if (url.pathname === "/ask" && request.method === "POST") {
      const asked = JSON.parse((await readBody(request)) || "{}") as Record<string, unknown>
      appendFileSync(HOST_COMMANDS, `${JSON.stringify(asked)}\n`)
      response.writeHead(204)
      response.end()
      return
    }
    const folder = url.searchParams.get("folder")
    if (url.pathname === "/" && folder !== null) {
      const load = (loads.get(folder) ?? 0) + 1
      loads.set(folder, load)
      log({ event: "page", folder, load, host: request.headers.host ?? null })
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      response.end(pageOf(folder, load))
      return
    }
    response.writeHead(404)
    response.end()
  }
  const server = createServer((request, response) => {
    answer(request, response).catch(() => {
      response.writeHead(500)
      response.end()
    })
  })
  server.on("upgrade", (request: IncomingMessage, socket: Duplex) => {
    const folder = new URL(request.url ?? "/", "http://code-server").searchParams.get("folder")
    if (folder === null || !acceptWebSocket(request, socket)) {
      socket.destroy()
      return
    }
    startHost(folder, extensions, socket)
  })
  rmSync(socketPath, { force: true })
  server.listen(socketPath, () => {
    log({
      event: "started",
      socket: socketPath,
      env: process.env,
      args,
    })
  })
  const end = (code: number) => {
    for (const host of hosts) host.kill("SIGTERM")
    server.close()
    process.exit(code)
  }
  process.on("SIGTERM", () => end(0))
  setInterval(() => {
    if (existsSync(CRASH)) {
      rmSync(CRASH, { force: true })
      log({ event: "crashed" })
      end(1)
    }
    if (existsSync(GONE)) {
      log({ event: "gone" })
      end(1)
    }
  }, 100)
}

const runReal = (program: string) => {
  const real = spawn(program, args, { stdio: "inherit", env: process.env })
  process.on("SIGTERM", () => real.kill("SIGTERM"))
  real.on("exit", (code) => process.exit(code ?? 1))
}

const realProgram = existsSync(REAL) ? readFileSync(REAL, "utf8").trim() : ""
if (existsSync(GONE)) {
  process.stderr.write("code-server: command not found\n")
  process.exit(127)
} else if (realProgram !== "" && existsSync(realProgram) && statSync(realProgram).isFile()) {
  runReal(realProgram)
} else if (args.includes("--version")) {
  process.stdout.write(`${VERSION}\n`)
} else if (option("--install-extension") !== undefined) {
  install(option("--install-extension") ?? "", option("--extensions-dir") ?? join(homedir(), "ext"))
} else {
  const socketPath = option("--socket")
  if (socketPath === undefined) {
    process.stderr.write("code-server (sandbox): no --socket\n")
    process.exit(2)
  }
  serve(socketPath, option("--extensions-dir") ?? join(homedir(), "ext"))
}
