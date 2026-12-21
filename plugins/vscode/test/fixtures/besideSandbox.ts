/**
 * The sandbox of the VS Code example in a process of its own, on the home given as its first
 * argument: it opens VS Code beside the conversation, prints `ready` once code-server answers, and
 * waits to be killed. What `beside-orphans.test.ts` kills at once, as a Daive that dies.
 */
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { Effect } from "effect"
import { REPO } from "../../src/sandbox/index.ts"
import { VsCode } from "../../src/shared/index.ts"

const home = process.argv[2] ?? ""
const project = fileURLToPath(new URL("../../../../examples/vscode", import.meta.url))

const program = Effect.gen(function* () {
  const client = yield* pluginClient(VsCode)
  yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
  yield* client.OpenEditor({ folder: join(home, "repos", REPO), at: null, where: "beside" })
  process.stdout.write("ready\n")
  return yield* Effect.never
}).pipe(Effect.provide(SandboxTestApp({ project, home, seed: "ready" })), Effect.scoped)

Effect.runPromise(program).catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`)
  process.exit(1)
})
