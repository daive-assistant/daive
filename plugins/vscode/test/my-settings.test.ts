import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { REPO } from "../src/sandbox/index.ts"
import { VsCode } from "../src/shared/index.ts"

const PROJECT = fileURLToPath(new URL("../../../examples/vscode", import.meta.url))

/** What my VS Code keeps, with the comments and the trailing commas a settings file collects. */
const SETTINGS = `{
  // I want the welcome page, whatever Daive prefers.
  "workbench.startupEditor": "welcomePage",
  "editor.fontSize": 15, /* kept */
}
`

describe("my VS Code settings beside the conversation, in the sandbox", () => {
  it.live(
    "a settings file with comments is copied once, a key I fixed stays out of Machine, and again copies it anew",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const client = yield* pluginClient(VsCode)
        const { home } = yield* sandbox.ListSandboxInfo()
        const folder = join(home, "repos", REPO)
        // The home of the sandbox's processes: where the fake `code` is the editor of the machine.
        const mine = join(home, "user-home", "Library", "Application Support", "Code", "User")
        mkdirSync(join(mine, "snippets"), { recursive: true })
        writeFileSync(join(mine, "settings.json"), SETTINGS)
        writeFileSync(join(mine, "keybindings.json"), "[\n  // none\n]\n")
        writeFileSync(join(mine, "snippets", "ts.json"), "{}\n")
        const profile = join(home, "data", "vscode", "user-data")

        const before = yield* until(
          client.WatchEditors(),
          (state) => state.beside._tag === "Stopped",
        )
        assert.isNull(before.copied)

        // The first start copies them, comments and all, and keeps what I fixed out of `Machine/`.
        yield* client.OpenEditor({ folder, at: null, where: "beside" })
        const after = yield* until(client.WatchEditors(), (state) => state.copied !== null)
        assert.strictEqual(after.copied?.from, "Visual Studio Code")
        assert.strictEqual(readFileSync(join(profile, "User", "settings.json"), "utf8"), SETTINGS)
        assert.ok(existsSync(join(profile, "User", "keybindings.json")))
        assert.ok(existsSync(join(profile, "User", "snippets", "ts.json")))
        const machine = JSON.parse(readFileSync(join(profile, "Machine", "settings.json"), "utf8"))
        assert.notProperty(machine, "workbench.startupEditor")
        assert.strictEqual(machine["window.autoDetectColorScheme"], true)
        assert.strictEqual(machine["workbench.activityBar.location"], "top")

        // Not again by itself: my editor changed, the copy did not.
        writeFileSync(join(mine, "settings.json"), '{ "editor.fontSize": 18 }\n')
        yield* client.StopBeside()
        yield* until(client.WatchEditors(), (state) => state.beside._tag === "Stopped")
        yield* client.OpenEditor({ folder, at: null, where: "beside" })
        yield* until(client.WatchEditors(), (state) => state.beside._tag === "Ready")
        assert.strictEqual(readFileSync(join(profile, "User", "settings.json"), "utf8"), SETTINGS)

        // By my click: the new copy, and the key I no longer fix comes back to `Machine/`.
        const { copied } = yield* client.UseMySettings()
        assert.strictEqual(copied, 3)
        assert.strictEqual(
          readFileSync(join(profile, "User", "settings.json"), "utf8"),
          '{ "editor.fontSize": 18 }\n',
        )
        const again = JSON.parse(readFileSync(join(profile, "Machine", "settings.json"), "utf8"))
        assert.strictEqual(again["workbench.startupEditor"], "none")
        yield* client.StopBeside()
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
