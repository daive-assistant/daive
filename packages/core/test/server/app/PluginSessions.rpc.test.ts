import {
  type ActionDef,
  isTextKey,
  literal,
  ME_GRANT,
  PluginManifest,
  parsePluginMessage,
  type Refused,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import * as Sdk from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Context, Effect, FileSystem, Option, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { PluginEnvFactory } from "../../../src/server/plugins/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Two Daives one after the other, on a real repository: more than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The facade the plugin `id` is given, as its layer receives it; `kinds`: its manifest's. */
const facadeOf = (id: string, kinds: ReadonlyArray<string> = []) =>
  Effect.gen(function* () {
    const factory = Option.getOrThrow(yield* Effect.serviceOption(PluginEnvFactory))
    const env = yield* factory.make(
      {
        manifest: new PluginManifest({
          id,
          name: id,
          description: "",
          ...(kinds.length === 0 ? {} : { actionKinds: kinds }),
        }),
        directory: "/nowhere",
        entries: {},
        options: {},
      },
      yield* Effect.scope,
      { settings: [], notices: [], events: [], store: null },
    )
    return Context.get(env, Sdk.Sessions)
  })

/** The sentence of a refusal: a key and its parameters. */
const sentenceOf = (refused: Refused) =>
  isTextKey(refused.message)
    ? { key: refused.message.key, params: refused.message.params }
    : refused.message

/** The refusal of a session nobody holds, `id`. */
const unknownOf = (id: string) => ({ key: "core.sessions.unknown", params: { id } })

const ACTION: ActionDef = {
  name: "open",
  label: literal("open"),
  description: literal("open"),
  inputs: [],
  outputs: [],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
}

describe("the sessions a plugin is given", () => {
  it.live("are its own, whole; another's is as unknown as no session", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugin-sessions-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      yield* Effect.gen(function* () {
        const held = yield* HeldSessions
        const probe = yield* facadeOf("probe")
        const other = yield* facadeOf("other")
        const mine = yield* held.create({ grant: ME_GRANT, cwd: folder, title: "Mine" })
        // Whatever origin it gives, a session a plugin opens is its own.
        const own = yield* probe.create({
          cwd: folder,
          title: "Probe's",
          origin: { plugin: "other", kind: "helper" },
        })
        assert.strictEqual((yield* held.get(own.id)).origin?.plugin, "probe")
        // Outside of any run, the rule behind it: `auto` only when it is my mode (`default`
        // here), the wider of mine and `acceptEdits` otherwise.
        const asked = yield* probe.create({ cwd: folder, permissionMode: "auto" })
        const opened = yield* held.get(asked.id)
        assert.deepStrictEqual(
          [opened.permissionMode, opened.grant.behind, opened.grant.gesture],
          ["acceptEdits", "rule", false],
        )
        yield* asked.close("keep")

        // Every session as a row shows it, never what was said.
        const rows = yield* probe.list
        assert.sameMembers(
          rows.map((row) => row.id),
          [mine.id, own.id],
        )
        for (const row of rows) {
          assert.notProperty(row, "pending")
          assert.notProperty(row, "queued")
          assert.notProperty(row, "lastWords")
          assert.notProperty(row, "result")
        }
        assert.deepStrictEqual(
          (yield* Stream.runHead(probe.changes)).pipe(Option.map((all) => all.length)),
          Option.some(2),
        )

        // Mine, another plugin's, and none at all: the same refusal, word for word.
        const unknown = sentenceOf(yield* Effect.flip(probe.own("no-such-session")))
        assert.deepStrictEqual(unknown, unknownOf("no-such-session"))
        const ofMine = sentenceOf(yield* Effect.flip(probe.own(mine.id)))
        assert.deepStrictEqual(ofMine, unknownOf(mine.id))
        const ofProbe = sentenceOf(yield* Effect.flip(other.own(own.id)))
        assert.deepStrictEqual(ofProbe, unknownOf(own.id))

        // Its own, whole: it reads it, writes in it, stops holding it.
        const again = yield* probe.own(own.id)
        assert.strictEqual((yield* again.summary).title, "Probe's")
        yield* again.send("hello")
        yield* first(held.changes, (all) =>
          all.some((one) => one.id === own.id && one.status === "idle" && one.started),
        )
        yield* again.close("keep")
        // Each call checks again that it is still held.
        assert.deepStrictEqual(
          sentenceOf(yield* Effect.flip(again.send("again"))),
          unknownOf(own.id),
        )
        // Mine is untouched.
        assert.strictEqual((yield* held.get(mine.id)).started, false)
      }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("a labelled message is the plugin's line, read back so after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-plugin-label-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      /** A Daive on `home`: built again, a Daive that restarted. */
      const daive = TestApp({ home })
      /** The first message of the session `id`, with its label if it has one. */
      const messagesOf = (id: string, rebuilt: boolean) =>
        Effect.gen(function* () {
          const held = yield* HeldSessions
          const all = yield* held.watch(id).pipe(
            Stream.filter((entry) => entry.event._tag === "UserMessage"),
            Stream.take(1),
            Stream.runCollect,
          )
          return all.flatMap((entry) => {
            if (entry.event._tag !== "UserMessage") return []
            assert.strictEqual(entry.rebuilt === true, rebuilt)
            const own = parsePluginMessage(entry.event.text)
            return [own === null ? { text: entry.event.text } : own]
          })
        })

      const id = yield* Effect.gen(function* () {
        const held = yield* HeldSessions
        const probe = yield* facadeOf("probe")
        const own = yield* probe.create({ cwd: folder, title: "Rounds" })
        yield* own.send("Round 7 of 20. Goal:\nMake the unit tests pass", {
          label: literal("Round 7"),
        })
        yield* first(held.changes, (all) =>
          all.some((one) => one.id === own.id && one.status === "idle" && one.started),
        )
        assert.deepStrictEqual(yield* messagesOf(own.id, false), [
          { label: literal("Round 7"), text: "Round 7 of 20. Goal:\nMake the unit tests pass" },
        ])
        // Without a label, it leaves as it was given.
        const plain = yield* probe.create({ cwd: folder, title: "Plain" })
        yield* plain.send("hello")
        yield* first(held.changes, (all) =>
          all.some((one) => one.id === plain.id && one.status === "idle" && one.started),
        )
        assert.deepStrictEqual(yield* messagesOf(plain.id, false), [{ text: "hello" }])
        return own.id
      }).pipe(Effect.provide(daive), Effect.scoped)

      // Restarted: the conversation, rebuilt from Claude Code's transcript, is labelled again.
      const again = yield* messagesOf(id, true).pipe(Effect.provide(daive), Effect.scoped)
      assert.deepStrictEqual(again, [
        { label: literal("Round 7"), text: "Round 7 of 20. Goal:\nMake the unit tests pass" },
      ])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("the plugin of an action kind finds the session its run opened, after a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-own-" }))
      const home = `${root}/home`
      yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
      yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
      /** A Daive on `home`: built again, a Daive that restarted. */
      const daive = TestApp({ home })

      const session = yield* Effect.gen(function* () {
        const client = yield* coreClient
        const { id: workspace } = yield* client.AddWorkspace({ path: "~/api" })
        yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
          all.some((one) => one.id === workspace),
        )
        // The plugin `acmes` declares the kind `acme`; the core opens its run's session under
        // its own origin.
        yield* facadeOf("acmes", ["acme"])
        const catalog = yield* Catalog
        yield* catalog.registerActionKind("acmes", {
          kind: "acme",
          label: literal("Acme"),
          definitions: Stream.concat(Stream.make([ACTION]), Stream.never),
          start: (scope) => Effect.asVoid(Effect.orDie(scope.openSession({}))),
        })
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("acmes", {
          trigger: "nightly",
          subject: { kind: "acme", name: "open" },
          targets: [{ kind: WORKSPACE_KIND, id: workspace }],
        })
        const done = yield* first(client.WatchRun({ id: run.id }), (one) =>
          ["succeeded", "failed"].includes(one.status),
        )
        assert.strictEqual(done.status, "succeeded")
        const [opened] = done.sessions
        assert.isDefined(opened)
        assert.strictEqual((yield* (yield* HeldSessions).get(opened ?? "")).origin?.plugin, "core")
        return opened ?? ""
      }).pipe(Effect.provide(daive), Effect.scoped)

      yield* Effect.gen(function* () {
        const acmes = yield* facadeOf("acmes", ["acme"])
        const other = yield* facadeOf("other")
        const own = yield* acmes.own(session)
        assert.strictEqual((yield* own.summary).id, session)
        const refused = sentenceOf(yield* Effect.flip(other.own(session)))
        assert.deepStrictEqual(refused, unknownOf(session))
      }).pipe(Effect.provide(daive), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
