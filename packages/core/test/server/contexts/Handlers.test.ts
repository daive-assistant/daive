import { SessionRpcs, SettingsRpcs, WorkspaceRpcs } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Redacted } from "effect"
import { RpcTest } from "effect/rpc"
import {
  AppInfo,
  Home,
  PluginGate,
  Redactor,
  ShellCommands,
} from "../../../src/server/platform/index.ts"
import {
  NoSpend,
  NoSubagents,
  OfferApprovals,
  ScriptedClaudeCode,
  ScriptedHub,
  SessionHandlers,
  SessionsLive,
  SilentNotices,
  SilentWriteNotes,
} from "../../../src/server/sessions/index.ts"
import {
  MemoryVault,
  SecretsRedaction,
  SettingsHandlers,
  SettingsLive,
} from "../../../src/server/settings/index.ts"
import { WouldDos } from "../../../src/server/shadow/index.ts"
import { WorkspaceHandlers, WorkspacesLive } from "../../../src/server/workspaces/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"

/**
 * The contexts of sessions, workspaces and settings wired the way `makeApp` wires them, without
 * plugins, with their handlers: what the core serves of them on `/rpc`.
 */
const contextsAt = (directory: string) => {
  const services = SessionsLive.pipe(
    // As `makeApp` composes it, beside the port of the subagents.
    Layer.provideMerge(OfferApprovals.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        SilentNotices.layer,
        SilentWriteNotes.layer,
        NoSpend.layer,
        // No catalog here: no session is offered a subagent.
        NoSubagents.layer,
      ),
    ),
    Layer.provideMerge(WorkspacesLive),
    Layer.provideMerge(Layer.merge(SecretsRedaction, WouldDos.layer)),
    Layer.provideMerge(SettingsLive),
    Layer.provideMerge(
      Layer.mergeAll(Redactor.layer, ShellCommands.layer, PluginGate.layer(new Map())),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        MemoryVault.layer,
        ScriptedClaudeCode.layer({ hub: new ScriptedHub(), pace: 0 }),
        Layer.succeed(AppInfo, {
          mode: "test",
          version: "test",
          project: { name: "test", root: directory },
          home: directory,
          port: null,
          startedAt: 0,
        }),
      ),
    ),
    Layer.provideMerge(WorkspacePortsAt(directory)),
    Layer.provideMerge(Home.layerAt(directory)),
  )
  return Layer.mergeAll(SettingsHandlers, WorkspaceHandlers, SessionHandlers).pipe(
    Layer.provideMerge(services),
  )
}

describe("the contexts of sessions, workspaces and settings, over their RPC groups", () => {
  it.live("answer, stream what they hold, or refuse with why", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-contexts-" })

      yield* Effect.gen(function* () {
        const settings = yield* RpcTest.makeClient(
          SettingsRpcs.omit("WatchClaudeSettings", "SetClaudeSettings"),
        )
        const saved = yield* settings.SetPreferences({ patch: { theme: "dark" } })
        assert.strictEqual(saved.theme, "dark")
        assert.strictEqual((yield* first(settings.WatchPreferences())).theme, "dark")
        const refused = yield* Effect.flip(settings.SetPreferences({ patch: { theme: "pink" } }))
        assert.strictEqual(keyOf(refused), "core.settings.preferencesRefused")

        // No plugin is loaded here: a secret of one is refused, never kept unread.
        const unloaded = yield* Effect.flip(
          settings.SetPluginSecret({
            plugin: "hello",
            name: "apiKey",
            value: Redacted.make("0123456789abcdef9a7c"),
          }),
        )
        assert.strictEqual(keyOf(unloaded), "core.settings.unknownPlugin")

        const workspaces = yield* RpcTest.makeClient(WorkspaceRpcs)
        assert.deepStrictEqual(yield* first(workspaces.WatchWorkspaces()), [])
        const folders = yield* workspaces.ListFolders({ path: null })
        assert.isTrue(folders.path.endsWith("/user-home"))

        const sessions = yield* RpcTest.makeClient(SessionRpcs)
        assert.deepStrictEqual(yield* first(sessions.WatchSessions()), [])
        const unknown = yield* Effect.flip(sessions.SendToSession({ id: "nobody", text: "hi" }))
        assert.strictEqual(keyOf(unknown), "core.sessions.unknown")
        const noWorkspace = yield* Effect.flip(sessions.CreateSession({ workspace: "api" }))
        assert.strictEqual(keyOf(noWorkspace), "core.workspaces.unknown")
      }).pipe(Effect.provide(contextsAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
