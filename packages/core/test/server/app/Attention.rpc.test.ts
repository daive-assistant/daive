import {
  type ActionDef,
  Allow,
  type AttentionView,
  type CatalogSnapshot,
  isTextKey,
  literal,
  ME_GRANT,
  NO_CHOICES,
  type OperationPreview,
  plan,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { type ActionKind, RunFailed } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository for the runs: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

/** The view of what waits for me once `when` holds of it. */
const viewWhen = (when: (view: AttentionView) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchAttention(), when))

const lineOf = (view: AttentionView, session: string) =>
  view.items.find((item) => item.source._tag === "Request" && item.source.session === session)

/** The line of the session `session` itself (not one of its requests). */
const sessionLineOf = (view: AttentionView, session: string) =>
  view.items.find((item) => item.source._tag === "Session" && item.source.id === session)

/** The line of the run `run`, any of its waits or its end. */
const runLineOf = (view: AttentionView, run: string) =>
  view.items.find((item) => item.source._tag === "Run" && item.source.id === run)

layer(TestApp(), { excludeTestServices: true })("what waits for me over WebSocket", (it) => {
  describe("a session that asks a permission", () => {
    it.effect("is a line that expires when it parks, gone once I answer", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          title: "Lint",
        })
        yield* client.SendToSession({ id, text: "/conversation asks-permission" })
        const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
        const line = lineOf(view, id)
        const [request] = (yield* (yield* HeldSessions).get(id)).pending
        assert.isDefined(request)
        assert.strictEqual(line?.id, `request:${id}:${request?.id}`)
        assert.strictEqual(line?.tier, "expiring")
        assert.strictEqual(line?.expiresAt, request?.parksAt)
        assert.strictEqual(line?.since, request?.askedAt)
        assert.isBelow(line?.since ?? Infinity, line?.expiresAt ?? 0)
        assert.strictEqual(
          line?.href,
          `/sessions/${id}?request=${encodeURIComponent(request?.id ?? "")}`,
        )
        assert.deepStrictEqual(line?.title, { literal: "Lint" })
        assert.deepStrictEqual(line?.why, {
          key: "core.attention.why.permission",
          params: { tool: "Bash" },
        })
        assert.strictEqual(
          view.nextDeadline,
          Math.min(...view.items.flatMap((item) => item.expiresAt ?? [])),
        )

        yield* client.AnswerPermission({ id, requestId: request?.id ?? "", decision: new Allow() })
        yield* viewWhen((view) => lineOf(view, id) === undefined)
      }),
    )
  })

  describe("a line I snooze", () => {
    it.effect("goes aside until its time, comes back when I say so, and is refused once gone", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          title: "Lint",
        })
        yield* client.SendToSession({ id, text: "/conversation asks-permission" })
        const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
        const line = lineOf(view, id)
        const until = Date.now() + 3_600_000

        yield* client.SnoozeAttention({ id: line?.id ?? "", until })
        const aside = yield* viewWhen((view) => lineOf(view, id) === undefined)
        const asleep = aside.snoozed.find((item) => item.id === line?.id)
        assert.strictEqual(asleep?.snoozedUntil, until)

        yield* client.SnoozeAttention({ id: line?.id ?? "", until: null })
        const back = yield* viewWhen((view) => lineOf(view, id) !== undefined)
        assert.isNull(lineOf(back, id)?.snoozedUntil)
        assert.lengthOf(back.snoozed, 0)

        const refused = yield* Effect.flip(
          client.SnoozeAttention({ id: `request:${id}:gone`, until }),
        )
        assert.strictEqual(refused._tag, "Refused")
        const message = refused._tag === "Refused" ? refused.message : undefined
        assert.isTrue(message !== undefined && isTextKey(message))
        assert.strictEqual(
          message !== undefined && isTextKey(message) ? message.key : null,
          "core.attention.snooze.gone",
        )
      }),
    )
  })

  describe("an answer done and unread", () => {
    it.effect("is a line to review until I say it is done, and done twice refuses nothing", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          title: "Hello",
        })
        yield* client.SendToSession({ id, text: "hello" })
        const view = yield* viewWhen((view) => sessionLineOf(view, id) !== undefined)
        const line = sessionLineOf(view, id)
        assert.strictEqual(line?.tier, "review")
        assert.strictEqual(line?.done, "read")

        yield* client.DoneAttention({ ids: [line?.id ?? ""] })
        yield* viewWhen((view) => sessionLineOf(view, id) === undefined)
        yield* client.DoneAttention({ ids: [line?.id ?? "", "notice:gone"] })
      }),
    )
  })
})

/** What a run of `acme:<name>` does. */
type Body = ActionKind["start"]

/** Every action of `acme`: on a workspace, nothing in, nothing out. */
const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

const PREVIEW: OperationPreview = {
  operation: "acme.post",
  label: literal("Post a note"),
  target: null,
  text: "Hello",
  facts: [],
}

/** The bodies of the kind `acme`: one write that waits for my yes, one that fails. */
const BODIES: Readonly<Record<string, Body>> = {
  post: (scope) => Effect.asVoid(scope.confirm({ preview: PREVIEW, allow: literal("Post") })),
  fails: () => Effect.fail(new RunFailed({ message: literal("It failed.") })),
}

/** The core's client, as the web interface holds it. */
type Client = Effect.Success<typeof coreClient>

/** Launches `acme:<name>` on the workspace `workspace` as the dialog would, planned as it plans. */
const launch = (client: Client, workspace: string, name: string) =>
  Effect.gen(function* () {
    const subject = { kind: "acme", name }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces(), (it) =>
      it.some((one) => one.id === workspace),
    )
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* client.Launch({ request: planned.request })).run.id
  })

/**
 * The real app on a temporary home, its Claude Code scripted, with a repository added as a
 * workspace and the kind `acme` registered: `run(name)` launches one of its actions.
 */
const withRuns = <A, E, R>(
  test: (
    client: Client,
    run: (name: string) => Effect.Effect<string, unknown>,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-desk-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      yield* (yield* Catalog).registerActionKind("acme", {
        kind: "acme",
        label: literal("Acme"),
        definitions: Stream.concat(
          Stream.make(Object.keys(BODIES).map(definitionOf)),
          Stream.never,
        ),
        start: (scope) => BODIES[scope.run.subject.name]?.(scope) ?? Effect.void,
      })
      const { id: workspace } = yield* client.AddWorkspace({ path: "~/api" })
      return yield* test(client, (name) => launch(client, workspace, name))
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("what waits for me in a run", () => {
  it.live("a write that waits for my yes is a line, gone once I answer it", () =>
    withRuns((client, run) =>
      Effect.gen(function* () {
        const id = yield* run("post")
        const view = yield* viewWhen((view) => runLineOf(view, id) !== undefined)
        const line = runLineOf(view, id)
        const asked = yield* first(client.WatchRun({ id }), (it) =>
          it.waits.some((wait) => wait._tag === "Confirm"),
        )
        const wait = asked.waits.find((one) => one._tag === "Confirm")
        assert.strictEqual(line?.id, `run:${id}:${wait?.id}`)
        assert.strictEqual(line?.tier, "blocking")
        assert.deepStrictEqual(line?.source, { _tag: "Run", id, wait: wait?.id ?? null })
        assert.isNull(line?.done)

        yield* client.AnswerWait({
          run: id,
          wait: wait?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        yield* viewWhen((view) => runLineOf(view, id) === undefined)
      }),
    ),
  )

  it.live("a broken run is a line until done dismisses it, and done twice refuses nothing", () =>
    withRuns((client, run) =>
      Effect.gen(function* () {
        const id = yield* run("fails")
        const view = yield* viewWhen((view) => runLineOf(view, id) !== undefined)
        const line = runLineOf(view, id)
        assert.strictEqual(line?.tier, "broken")
        assert.strictEqual(line?.done, "dismiss")

        yield* client.DoneAttention({ ids: [line?.id ?? ""] })
        yield* viewWhen((view) => runLineOf(view, id) === undefined)
        assert.isFalse((yield* first(client.WatchRun({ id }))).waitingForMe)
        yield* client.DoneAttention({ ids: [line?.id ?? ""] })
      }),
    ),
  )
})

describe("what waits for me across a restart", () => {
  it.live(
    "keeps a request a restart parked, as blocking work",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-attention-" })
        const daive = TestApp({ home })

        const id = yield* Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            title: "Lint",
          })
          yield* client.SendToSession({ id, text: "/conversation asks-permission" })
          const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
          assert.strictEqual(lineOf(view, id)?.tier, "expiring")
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
          const line = lineOf(view, id)
          const [request] = (yield* (yield* HeldSessions).get(id)).pending
          assert.strictEqual(line?.tier, "blocking")
          assert.isNull(line?.expiresAt)
          assert.strictEqual(line?.since, request?.parkedAt)
          assert.isNull(view.nextDeadline)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )
})
