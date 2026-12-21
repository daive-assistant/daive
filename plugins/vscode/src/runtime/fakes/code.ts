/**
 * The sandbox's `code` (`clis`): it stands for VS Code's command, never the real one. It writes the
 * arguments of each call, one JSON array a line, to `<user-home>/code-calls.jsonl` (the sandbox's
 * `HOME`), and answers `--version` as VS Code does. `--install-extension <vsix>` unpacks the package
 * into `<user-home>/.vscode/extensions/`; once it is there, a call that opens a folder also starts
 * the fake extension host (`extensionHost.ts`) on it, unless one already runs there. Run by the
 * sandbox's node, from its `<home>/bin`.
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

/** The file the calls are written to, in the user home of the sandbox. */
const CALLS = "code-calls.jsonl"

/** What `code --version` prints: its version, its commit, its architecture. */
const VERSION = ["1.151.0", "0000000000000000000000000000000000000000", "arm64"]

/** Where the extension is unpacked, and where the hosts say they run. */
const EXTENSION = join(homedir(), ".vscode", "extensions", "daive.daive-companion")
const HOSTS = join(homedir(), ".vscode", "hosts")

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

const install = (vsix: string) => {
  const entries = unzip(readFileSync(vsix))
  rmSync(EXTENSION, { recursive: true, force: true })
  for (const [name, data] of entries) {
    if (!name.startsWith("extension/") || name.endsWith("/")) continue
    const file = join(EXTENSION, name.slice("extension/".length))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Starts the fake extension host on `folder`, detached, unless one already runs there. */
const startHost = (folder: string) => {
  if (!existsSync(join(EXTENSION, "extension.cjs"))) return
  mkdirSync(HOSTS, { recursive: true })
  const mark = join(HOSTS, `${createHash("sha256").update(folder).digest("hex").slice(0, 16)}.pid`)
  if (existsSync(mark) && alive(Number(readFileSync(mark, "utf8")))) return
  const own = fileURLToPath(import.meta.url)
  const host = join(dirname(own), `extensionHost${own.slice(own.lastIndexOf("."))}`)
  const child = spawn(process.execPath, [host, "--extension", EXTENSION, "--folder", folder], {
    detached: true,
    stdio: "ignore",
    env: process.env,
  })
  if (child.pid !== undefined) writeFileSync(mark, String(child.pid))
  child.unref()
}

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const args = process.argv.slice(2)
appendFileSync(join(homedir(), CALLS), `${JSON.stringify(args)}\n`)
if (args.includes("--version")) process.stdout.write(`${VERSION.join("\n")}\n`)
const vsix = args.indexOf("--install-extension")
if (vsix !== -1 && args[vsix + 1] !== undefined) install(args[vsix + 1] ?? "")
const folder = args.find((arg) => arg.startsWith("/") && isFolder(arg))
if (folder !== undefined) startHost(folder)
