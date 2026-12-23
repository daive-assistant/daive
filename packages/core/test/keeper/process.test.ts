import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"

const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const clean of cleanups.splice(0).toReversed()) await clean()
})

describe("the keeper's process", () => {
  it("listens once told where, never opens a debugger, and stops with its command", async () => {
    const folder = mkdtempSync(join(tmpdir(), "daive-keeper-"))
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
    const child = spawn(
      process.execPath,
      ["--disable-sigusr1", fileURLToPath(new URL("../../src/keeper/main.ts", import.meta.url))],
      { stdio: ["pipe", "pipe", "pipe", "pipe"] },
    )
    cleanups.push(() => child.kill("SIGKILL"))
    const probe = createServer()
    await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done))
    const { port } = probe.address() as AddressInfo
    await new Promise((done) => probe.close(done))
    ;(child.stdio[3] as NodeJS.WritableStream).end(
      JSON.stringify({ home: folder, port, key: "k", bridges: [] }),
    )
    await new Promise((done) => child.stdout?.once("data", done))
    let said = ""
    child.stderr?.on("data", (chunk) => {
      said += String(chunk)
    })
    child.kill("SIGUSR1")
    const answer = await fetch(`http://127.0.0.1:${port}/`)
    expect(answer.status).toBe(200)
    expect(said).not.toContain("Debugger")
    const ended = new Promise((done) => child.once("exit", done))
    child.stdin?.end()
    await ended
  })
})
