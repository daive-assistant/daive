import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CODE_SERVER_LOG } from "../src/sandbox/index.ts"
import { VsCode } from "../src/shared/index.ts"

const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))
const FIXTURE = fileURLToPath(new URL("./fixtures/besideSandbox.ts", import.meta.url))

/** Whether the process `pid` runs. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The pids the fake code-server said it started with, in the sandbox's user home. */
const startedPids = (home: string): ReadonlyArray<number> => {
  const file = join(home, "user-home", CODE_SERVER_LOG)
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as { readonly event?: string; readonly pid?: number })
    .filter((event) => event.event === "started")
    .map((event) => Number(event.pid))
}

describe("the orphans of VS Code beside the conversation", () => {
  it.live(
    "a sandbox killed at once leaves code-server behind; started again on its home, it stops it",
    () =>
      Effect.gen(function* () {
        const home = mkdtempSync(join(tmpdir(), "daive-vscode-orphans-"))
        let orphan = 0
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            try {
              if (orphan !== 0) process.kill(-orphan, "SIGKILL")
            } catch {}
            rmSync(home, { recursive: true, force: true })
          }),
        )

        // The sandbox's server, in a process of its own, killed once code-server answers.
        const server = spawn(process.execPath, [FIXTURE, home], {
          stdio: ["ignore", "pipe", "inherit"],
        })
        yield* Effect.callback<void>((resume) => {
          server.stdout.on("data", (chunk: Buffer) => {
            if (chunk.toString("utf8").includes("ready")) resume(Effect.void)
          })
          server.on("exit", () => resume(Effect.die(new Error("the sandbox ended early"))))
        }).pipe(Effect.timeout("60 seconds"))
        orphan = startedPids(home)[0] ?? 0
        assert.isTrue(orphan > 0 && alive(orphan))
        server.kill("SIGKILL")
        yield* Effect.callback<void>((resume) => {
          if (server.exitCode !== null || server.signalCode !== null) resume(Effect.void)
          else server.on("exit", () => resume(Effect.void))
        })
        yield* Effect.sleep("300 millis")
        // Its Daive died at once: nothing stopped it.
        assert.isTrue(alive(orphan))

        // Started again on its home: the orphan is stopped before anything else.
        yield* Effect.gen(function* () {
          const client = yield* pluginClient(VsCode)
          yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
          yield* Effect.gen(function* () {
            while (alive(orphan)) yield* Effect.sleep("50 millis")
          }).pipe(Effect.timeout("10 seconds"))
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home })), Effect.scoped)
        assert.isFalse(alive(orphan))
      }).pipe(Effect.scoped),
    90_000,
  )
})
