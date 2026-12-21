import {
  type ActionDef,
  type CatalogSnapshot,
  type Launchable,
  literal,
  type RelatedSection,
  subjectKey,
  type WorkspaceChoice,
} from "@daive/sdk/contracts"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The catalog RPCs over WebSocket, the real app on an ephemeral port. Its home is `<root>/home`;
 * the person's home folder is `<root>/home/user-home`, where the repository `api` is, added as a
 * workspace.
 */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-cat-rpc-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      return yield* test(id)
    }).pipe(Effect.provide(TestApp({ home: `${root}/home` })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

interface Thing {
  readonly id: string
  readonly workspace: string | null
}

/** A kind of the test `probe`, whose things are where they say. */
const thingKind: TargetKind<Thing> = {
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "team",
  fields: {},
  identify: (thing) => ({
    id: thing.id,
    label: `thing#${thing.id}`,
    title: `Thing ${thing.id}`,
    url: null,
    href: null,
    name: `thing-${thing.id}`,
  }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id, workspace: null }),
  workspaceFor: (thing): WorkspaceChoice =>
    thing.workspace === null
      ? { _tag: "Nowhere", reason: literal("nowhere") }
      : { _tag: "Found", workspace: thing.workspace },
}

const probeDef = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "workspace" }],
  effects: "read",
  issues: [],
})

/**
 * A kind of action whose definitions say where I edit them: a page of Daive for `review`, a URL
 * for `away`, nothing for `plain`, and a function that throws for `broken`.
 */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  editorOf: (def) => {
    switch (def.name) {
      case "review":
        return `/p/probe/actions/${encodeURIComponent(def.name)}`
      case "away":
        return "https://example.invalid/away"
      case "broken":
        throw new Error("no editor")
      default:
        return null
    }
  },
  definitions: Stream.concat(
    Stream.make(["review", "away", "plain", "broken"].map(probeDef)),
    Stream.never,
  ),
  start: () => Effect.void,
}

describe("the catalog over WebSocket", () => {
  it.live("lists the core's kinds of target, and finds a workspace as a target", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.targetKinds.some((kind) => kind.kind === "worktree"),
        )
        assert.deepStrictEqual(
          snapshot.targetKinds.map((kind) => [kind.kind, kind.plugin]),
          [
            ["workspace", "core"],
            ["worktree", "core"],
          ],
        )

        const [found, gone] = yield* client.ListTargets({
          refs: [
            { kind: "workspace", id: workspace },
            { kind: "nothing", id: "1" },
          ],
        })
        assert.strictEqual(found?._tag === "Found" && found.snapshot.label, "api")
        assert.deepStrictEqual(found?._tag === "Found" && found.snapshot.workspace, {
          _tag: "Found",
          workspace,
        })
        assert.strictEqual(gone?._tag === "Gone" && keyOf(gone.reason), "core.targets.unknownKind")
      }),
    ),
  )

  it.live("gives a workspace page its sections, and a target its links", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("probe", thingKind)
        yield* catalog.publish(
          "probe",
          "thing",
          Stream.concat(
            Stream.make([
              { id: "1", workspace },
              { id: "2", workspace: null },
            ]),
            Stream.never,
          ),
        )

        const sections = yield* first(
          client.WatchRelatedTargets({ workspace }),
          (all: ReadonlyArray<RelatedSection>) => all.some((one) => one.kind === "probe.thing"),
        )
        assert.deepStrictEqual(
          sections
            .filter((one) => one.kind === "probe.thing")
            .map((one) => one.targets.map((target) => target.label)),
          [["thing#1"]],
        )

        const linked = yield* client.ListLinks({ target: { kind: "probe.thing", id: "1" } })
        assert.deepStrictEqual(
          linked.map(({ link, other }) => [link.relation, other.ref, other.label]),
          [["in", { kind: "workspace", id: workspace }, "api"]],
        )
        assert.deepStrictEqual(
          yield* client.ListLinks({ target: { kind: "probe.thing", id: "2" } }),
          [],
        )
      }),
    ),
  )

  it.live("says where I edit an action: a page of Daive, and nothing else", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* (yield* Catalog).registerActionKind("probe", probeKind)
        const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.launchables.some((one) => subjectKey(one.subject) === "probe:review"),
        )
        assert.deepStrictEqual(
          snapshot.actionKinds.map((kind) => [kind.kind, kind.plugin]),
          [
            ["session", "core"],
            ["probe", "probe"],
          ],
        )
        const editorOf = (key: string) =>
          snapshot.launchables.find((one: Launchable) => subjectKey(one.subject) === key)?.editor
        assert.strictEqual(editorOf("probe:review"), "/p/probe/actions/review")
        assert.isUndefined(editorOf("probe:away"))
        assert.isUndefined(editorOf("probe:plain"))
        assert.isUndefined(editorOf("probe:broken"))
        // The core's own action is edited in Settings.
        assert.strictEqual(editorOf("session:new"), "/settings/sessions")
      }),
    ),
  )
  it.live("tells what holds a run started alone, and which kinds always open a session", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const waits = literal("Its folder was never approved here: its runs will wait for me.")
        yield* (yield* Catalog).registerActionKind("probe", {
          ...probeKind,
          alwaysOpensSession: true,
          definitions: Stream.concat(
            Stream.make([{ ...probeDef("held"), waitsAlone: waits }, probeDef("free")]),
            Stream.never,
          ),
        })
        const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
          it.launchables.some((one) => subjectKey(one.subject) === "probe:held"),
        )
        const waitsOf = (key: string) =>
          snapshot.launchables.find((one: Launchable) => subjectKey(one.subject) === key)
            ?.waitsAlone
        assert.deepStrictEqual(waitsOf("probe:held"), waits)
        assert.isUndefined(waitsOf("probe:free"))
        const opens = (kind: string) =>
          snapshot.actionKinds.find((one) => one.kind === kind)?.alwaysOpensSession
        assert.isTrue(opens("probe"))
        assert.isTrue(opens("session"))
      }),
    ),
  )
})
