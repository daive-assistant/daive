// A long process of the core's tests, as a plugin would serve one: `node serve.mjs <socket>
// [flags]` answers `GET /healthz` on the Unix socket `<socket>`, and writes what it is told to.
//   --never-ready  never listens: its health never answers
//   --stubborn     ignores SIGTERM: only SIGKILL stops it
//   --child        starts a child of its own, in its group, whose id it writes in `<socket>.child`
//   --env <file>   writes its environment, as JSON, in `<file>`
//   --exit         ends at once, with code 3
import { spawn } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"

const [socket, ...flags] = process.argv.slice(2)
const has = (flag) => flags.includes(flag)
const envFile = flags.includes("--env") ? flags[flags.indexOf("--env") + 1] : undefined

if (envFile !== undefined) writeFileSync(envFile, JSON.stringify(process.env))
process.stdout.write("starting\n")
process.stderr.write("Authorization: Bearer a-token-of-the-fixture\n")
if (has("--exit")) process.exit(3)
if (has("--stubborn")) process.on("SIGTERM", () => process.stdout.write("SIGTERM ignored\n"))
if (has("--child")) {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })
  writeFileSync(`${socket}.child`, String(child.pid))
}

// Alive whatever happens to the socket.
setInterval(() => {}, 1000)

if (!has("--never-ready")) {
  rmSync(socket, { force: true })
  createServer((incoming, answer) => {
    if (incoming.url === "/healthz") {
      answer.writeHead(200, { "content-type": "application/json" })
      answer.end(JSON.stringify({ status: "alive", pid: process.pid }))
    } else {
      answer.writeHead(404).end()
    }
  }).listen(socket, () => process.stdout.write("listening\n"))
}
