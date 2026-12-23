import { join } from "node:path"
import {
  type ActionDef,
  type AutomationsView,
  type CatalogSnapshot,
  CORE_RPC_PATH,
  type CustomEventDocument,
  type CustomEventEntry,
  type DaiveEvent,
  DEFAULT_AUTOMATIONS,
  type EventKind,
  issueText,
  literal,
  ME_GRANT,
  NO_CHOICES,
  newDraftId,
  plan,
  type RuleSpec,
  type Run,
  seenOf,
  type TargetLookup,
  TriggerRpcs,
  type Value,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { conversation as scripted, step } from "@daive/sdk/sandbox"
import { type ActionKind, RunFailed } from "@daive/sdk/server"
import { NodeServices, NodeSocket } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, Stream } from "effect"
import { HttpServer } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import { Home } from "../../../src/server/platform/index.ts"
import { EVENT_REQUEST } from "../../../src/server/sessions/adapters/scripted/conversations/index.ts"
import { accessHeaders, coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { conversation, eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git and a watched folder, on a machine that may be busy.
vi.setConfig({ testTimeout: 60_000 })

const BUILD: CustomEventDocument = {
  version: 1,
  name: "build_finished",
  label: "Build finished",
  description: "A build ended.",
  data: { record: { branch: "string", failures: "integer" }, required: ["branch"] },
}

const codes = (entry: CustomEventEntry) => entry.issues.map((one) => keyOf(issueText(one)))

const setup = Effect.gen(function* () {
  const { customEvents: folder } = yield* Home
  const fs = yield* FileSystem.FileSystem
  const client = yield* coreClient
  return { client, fs, folder, fileOf: (name: string) => join(folder, `${name}.json`) }
})

/** The kinds of event Daive knows, once `when` holds of them. */
const kindsWhen = (when: (kinds: ReadonlyArray<EventKind>) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchEventKinds(), when))

const has = (name: string) => (kinds: ReadonlyArray<EventKind>) =>
  kinds.some((one) => one.name === name)

describe("my events", () => {
  it.live("are files of the project, known beside those of Daive as soon as they are saved", () =>
    Effect.gen(function* () {
      const { client, fs, folder, fileOf } = yield* setup
      assert.isFalse(yield* fs.exists(folder))
      const saved = yield* client.SaveCustomEvent({ document: BUILD, previous: null, base: null })
      assert.strictEqual(saved.file, fileOf("build_finished"))
      assert.deepNestedInclude(JSON.parse(yield* fs.readFileString(saved.file)), {
        name: "build_finished",
        "data.type": "object",
      })
      const kinds = yield* kindsWhen(has("custom.build_finished"))
      assert.isTrue(kinds.some((one) => one.owner === "core"))
      const catalog = yield* first(client.WatchCatalog(), (one) => (one.events ?? []).length > 0)
      // The catalog has mine alone: what a step of a workflow may record.
      assert.deepStrictEqual(
        catalog.events?.map((one) => one.name),
        ["custom.build_finished"],
      )

      yield* client.DeleteCustomEvent({ name: "build_finished" })
      assert.isFalse(yield* fs.exists(saved.file))
      yield* kindsWhen((all) => !has("custom.build_finished")(all))
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )

  it.live("are renamed, and never saved over a change, another one, or with a problem", () =>
    Effect.gen(function* () {
      const { client, fs, fileOf } = yield* setup
      const save = (
        document: CustomEventDocument,
        previous: string | null = null,
        base: string | null = null,
      ) => client.SaveCustomEvent({ document, previous, base })
      const one = yield* save(BUILD)
      yield* save({ ...BUILD, name: "other" })
      assert.isNotNull(
        keyOf(yield* Effect.flip(save({ ...BUILD, name: "other" }, "build_finished"))),
      )
      assert.isNotNull(keyOf(yield* Effect.flip(save({ ...BUILD, name: "Not a name" }))))

      const renamed = yield* save({ ...BUILD, name: "built" }, "build_finished", one.digest)
      assert.isFalse(yield* fs.exists(fileOf("build_finished")))
      yield* kindsWhen((all) => has("custom.built")(all) && !has("custom.build_finished")(all))
      yield* fs.writeFileString(
        renamed.file,
        (yield* fs.readFileString(renamed.file)).replace("A build", "The build"),
      )
      const changed = yield* Effect.flip(save(BUILD, "built", renamed.digest))
      assert.match(keyOf(changed) ?? "", /refused\.changed$/)
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )

  it.live("edited by hand, are read again; one that does not read is listed, never recorded", () =>
    Effect.gen(function* () {
      const { client, fs, folder, fileOf } = yield* setup
      yield* fs.makeDirectory(folder, { recursive: true })
      yield* fs.writeFileString(fileOf("broken"), "{ not json")
      const entries = yield* first(client.WatchCustomEvents(), (all) => all.length === 1)
      assert.match(entries.flatMap(codes)[0] ?? "", /issue\.unreadable$/)
      const over = yield* Effect.flip(
        client.SaveCustomEvent({
          document: { ...BUILD, name: "broken" },
          previous: "broken",
          base: null,
        }),
      )
      assert.match(keyOf(over) ?? "", /refused\.unreadable$/)
      assert.strictEqual(yield* fs.readFileString(fileOf("broken")), "{ not json")
      assert.isFalse(has("custom.broken")(yield* kindsWhen(() => true)))
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )

  it.live("begin as a draft Claude writes with me, whose conversation follows it once saved", () =>
    Effect.gen(function* () {
      const { client } = yield* setup
      const id = newDraftId(1, 0.5)
      yield* client.CreateCustomEventDraft({
        id,
        document: { ...BUILD, name: "", label: "", description: "", data: { record: {} } },
        origin: null,
      })
      const { session } = yield* client.OpenCustomEventAuthor({ about: { _tag: "Draft", id } })
      yield* client.SendToSession({ id: session, text: `${EVENT_REQUEST}, please.` })
      yield* conversation(client.WatchSession({ id: session }))
      const draft = yield* first(
        client.WatchCustomEventDraft({ id }),
        (state) => state._tag === "Draft" && state.entry.name === "build_finished",
      )
      assert(draft._tag === "Draft" && draft.entry.document !== null)
      assert.deepStrictEqual(draft.entry.issues, [])
      // A draft is no event yet.
      assert.isFalse(has("custom.build_finished")(yield* kindsWhen(() => true)))
      yield* client.PromoteCustomEventDraft({ id, document: draft.entry.document })
      yield* kindsWhen(has("custom.build_finished"))
      const sessions = yield* eventually(
        first(client.WatchSessions()),
        (all) => all[0]?.origin?.label === "build_finished",
      )
      assert.strictEqual(sessions[0]?.origin?.href, "/events/mine/build_finished")
      assert.deepStrictEqual(yield* first(client.WatchCustomEventDrafts()), [])
    }).pipe(Effect.scoped, Effect.provide([TestApp(), NodeServices.layer])),
  )
})

// ——— Recording one ———

const definition = (name: string, inputs: ActionDef["inputs"] = []): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs,
  outputs: [],
  bindings: [],
  effects: "read",
  issues: [],
})

const BRANCH: ActionDef["inputs"] = [
  { name: "branch", type: "string", label: literal("Branch"), required: false },
]

/**
 * The kind `probe`: `tell` records `build_finished` (twice under one name), `wrong` records what is
 * refused, `chain` records again on the branch it was given, `claude` has its session record one,
 * `quiet` does nothing.
 */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  dryRuns: true,
  definitions: Stream.concat(
    Stream.make([
      definition("tell"),
      definition("wrong"),
      definition("borrow"),
      definition("tried"),
      definition("claude", BRANCH),
      definition("quiet", BRANCH),
      definition("overheard"),
      definition("chain", BRANCH),
    ]),
    Stream.never,
  ),
  start: (scope) => {
    const record = (
      name: string,
      inputs: Readonly<Record<string, Value>>,
      more: { readonly once?: string; readonly trust?: "outside"; readonly checkOnly?: true } = {},
    ) =>
      scope
        .record({ name, inputs, ...more })
        .pipe(Effect.mapError(({ message }) => new RunFailed({ message })))
    switch (scope.run.subject.name) {
      case "tell":
        return Effect.gen(function* () {
          const one = yield* record("build_finished", { branch: "main" }, { once: "built" })
          const two = yield* record("build_finished", { branch: "main" }, { once: "built" })
          assert.deepStrictEqual([one.duplicate, two.duplicate], [false, true])
          assert.strictEqual(one.event, two.event)
        })
      case "wrong":
        return record("build_finished", { branch: 3, other: "x" })
      case "tried":
        return Effect.gen(function* () {
          yield* record("build_finished", { branch: "main" }, { checkOnly: true })
          return yield* record("build_finished", { branch: 3 }, { checkOnly: true })
        })
      case "claude":
        return Effect.gen(function* () {
          const session = yield* Effect.orDie(scope.openSession({}))
          yield* Effect.orDie(session.send("/conversation record"))
          yield* session.watch.pipe(
            Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
            Stream.runDrain,
            Effect.orDie,
          )
        })
      case "quiet":
        return Effect.void
      case "overheard":
        return record("build_finished", { branch: "theirs" }, { trust: "outside" })
      case "borrow":
        return record("core.run.failed", {})
      default: {
        const branch = scope.inputs.find((one) => one.name === "branch")?.value ?? "none"
        return record("build_finished", { branch: `${branch}+` })
      }
    }
  },
}

const triggersClient = Effect.gen(function* () {
  const address = yield* HttpServer.addressFormattedWith((it) => Effect.succeed(it))
  const access = yield* accessHeaders
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    ),
  )
  return yield* RpcClient.make(TriggerRpcs).pipe(Effect.provide(protocol))
})

const RECORD = scripted("record", {
  turns: [
    [
      step.callDaive({ _tag: "ToolRef", fullName: "core_list_events" }, {} as never),
      step.callDaive({ _tag: "ToolRef", fullName: "core_record_event" }, {
        name: "build_finished",
        inputs: { branch: "main" },
      } as never),
      step.callDaive({ _tag: "ToolRef", fullName: "core_record_event" }, {
        name: "nope",
      } as never),
      step.say("Ok."),
    ],
  ],
})

/** The app with the workspace `api`, the kind `probe`, and `build_finished` declared. */
const withApp = <A, E, R>(test: (workspace: string, folder: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* (yield* Catalog).registerActionKind("probe", probeKind)
      yield* client.SaveCustomEvent({ document: BUILD, previous: null, base: null })
      yield* kindsWhen(has("custom.build_finished"))
      return yield* test(id, `${root}/home/user-home/api`)
    }).pipe(
      Effect.scoped,
      Effect.provide(TestApp({ home: `${root}/home`, conversations: [RECORD] })),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const ended = (run: Run) => ["succeeded", "failed", "cancelled"].includes(run.status)

/** Launches `name` of `probe` in `workspace`, as the dialog does; its run once it ended. */
const launch = (name: string, workspace: string, shadow = false) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => one.subject.name === name),
    )
    const launchable = snapshot.launchables.find((one) => one.subject.name === name)
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* client.Launch({
      request: { ...planned.request, ...(shadow ? { shadow: true } : {}) },
    })
    return yield* first(client.WatchRun({ id: run.id }), ended)
  })

/** The events of mine recorded, once there are `count` of them, the oldest first. */
const recorded = (count: number) =>
  Effect.flatMap(Events, (events) =>
    events.follow({ at: 0, id: "" }).pipe(
      Stream.filter((event: DaiveEvent) => event.name === "custom.build_finished"),
      Stream.take(count),
      Stream.runCollect,
      Effect.map((all) => [...all]),
    ),
  )

const rule = (patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "r-1",
  name: "On a build",
  enabled: true,
  on: ["custom.build_finished"],
  where: {},
  subject: { kind: "probe", name: "chain" },
  inputs: {},
  inputsFrom: { branch: "branch" },
  ...patch,
})

/** Saves `spec`, then lets it start alone on what the page shows of it, as I do. */
const saveAlone = (spec: RuleSpec) =>
  Effect.gen(function* () {
    const client = yield* triggersClient
    yield* client.SaveRule({ rule: spec, alone: null })
    const view = yield* first(client.WatchAutomations(), (it: AutomationsView) =>
      it.rules.some((one) => one.id === spec.id && one.sight !== null),
    )
    const sight = view.rules.find((one) => one.id === spec.id)?.sight
    if (sight == null) return yield* Effect.die(new Error("no sight"))
    assert.deepStrictEqual(sight.inputsFrom, spec.inputsFrom)
    yield* client.AllowAlone({ owner: "core", rule: spec.id, seen: seenOf(sight) })
  })

/** The firings of my rule, once `when` holds of them. */
const firingsWhen = (when: (view: AutomationsView) => boolean) =>
  Effect.map(
    Effect.flatMap(triggersClient, (client) => first(client.WatchAutomations(), when)),
    (view) => view.firings,
  )

describe("recording an event of mine", () => {
  it.live("from a run: once under one name, from that run", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const run = yield* launch("tell", workspace)
        assert.strictEqual(run.status, "succeeded", JSON.stringify(run.error))
        const [event] = yield* recorded(1)
        assert.deepStrictEqual(event?.data, { branch: "main" })
        assert.deepInclude(event?.source, { ref: "probe:tell", href: `/runs/${run.id}` })
        assert.deepInclude(event?.scope, { run: run.id })
        assert.strictEqual(event?.trust, "own")
      }),
    ),
  )

  it.live("refuses what is not its fields, and any name of Daive's", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const wrong = yield* launch("wrong", workspace)
        assert.strictEqual(wrong.status, "failed")
        assert.match(keyOf(wrong.error) ?? "", /record\.fields$/)
        const borrowed = yield* launch("borrow", workspace)
        assert.strictEqual(borrowed.status, "failed")
        assert.match(keyOf(borrowed.error) ?? "", /record\.notMine$/)
        // A test: what fits is checked and not recorded, what does not is refused all the same.
        const tried = yield* launch("tried", workspace)
        assert.strictEqual(tried.status, "failed")
        assert.match(keyOf(tried.error) ?? "", /record\.fields$/)
        // Nothing of the three was kept: the first one there is comes from here.
        yield* launch("tell", workspace)
        assert.deepStrictEqual(
          (yield* recorded(1)).map((one) => one.data),
          [{ branch: "main" }],
        )
      }),
    ),
  )

  it.live("from a session: Claude lists mine, records one, and reads why another is refused", () =>
    withApp((workspace, folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const session = yield* (yield* HeldSessions).create({
          cwd: folder,
          workspace,
          grant: ME_GRANT,
        })
        yield* client.SendToSession({ id: session.id, text: "/conversation record" })
        const entries = yield* client.WatchSession({ id: session.id }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
        )
        const said = [...entries].flatMap(({ event }) =>
          event._tag === "ToolResult" ? [JSON.stringify(event)] : [],
        )
        assert.strictEqual(said.length, 3, "no card, three answers")
        assert.include(said[0], "custom.build_finished")
        assert.include(said[1], "custom.build_finished")
        assert.include(said[2], "nope")
        const [event] = yield* recorded(1)
        assert.deepInclude(event?.source, { owner: "core", session: session.id })
        assert.deepInclude(event?.scope, { session: session.id })
        assert.deepStrictEqual(event?.data, { branch: "main" })
      }),
    ),
  )
})

describe("an automation on an event of mine", () => {
  it.live("asks me first, its input taken from the event", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* triggersClient
        yield* client.SaveRule({ rule: rule({ workspace }), alone: null })
        yield* launch("tell", workspace)
        const [firing] = yield* firingsWhen((view) => view.firings[0]?.status === "launched")
        const run = yield* first((yield* coreClient).WatchRun({ id: firing?.run ?? "" }))
        assert.strictEqual(run.status, "queued")
        assert.deepStrictEqual(
          run.inputs.map((one) => [one.name, one.value]),
          [["branch", "main"]],
        )
      }),
    ),
  )

  it.live("gives what others wrote as what others wrote", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* triggersClient
        yield* client.SaveRule({ rule: rule({ workspace }), alone: null })
        yield* launch("overheard", workspace)
        assert.strictEqual((yield* recorded(1))[0]?.trust, "outside")
        const [firing] = yield* firingsWhen((view) => view.firings[0]?.status === "launched")
        const run = yield* first((yield* coreClient).WatchRun({ id: firing?.run ?? "" }))
        assert.isTrue(run.readOutside)
        assert.deepStrictEqual(
          run.inputs.map((one) => [one.value, one.trust]),
          [["theirs", "outside"]],
        )
      }),
    ),
  )

  it.live("alone, a chain that feeds itself stops at the depth the guards allow", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        yield* saveAlone(rule({ workspace }))
        const first = yield* launch("tell", workspace)
        const firings = yield* firingsWhen((view) =>
          view.firings.some((one) => one.status === "skipped"),
        )
        const stopped = firings.find((one) => one.status === "skipped")
        assert.isNotNull(stopped?.note ?? null)
        const events = yield* recorded(firings.length)
        // Each event says how deep in the chain it is, and what led to it.
        assert.deepStrictEqual(
          events.map((one) => one.scope?.depth ?? 0),
          events.map((_, index) => index),
        )
        assert.isTrue(events.slice(1).every((one) => one.scope?.cause !== undefined))
        assert.strictEqual(events[0]?.scope?.run, first.id)
        // Its input followed the event each time.
        assert.deepStrictEqual(
          events.map((one) => one.data.branch),
          events.map((_, index) => `main${"+".repeat(index)}`),
        )
      }),
    ),
  )

  it.live(
    "alone on what a session recorded: what it read outside, the chain and the caps hold",
    () =>
      withApp((workspace, folder) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* saveAlone(rule({ workspace, subject: { kind: "probe", name: "claude" } }))
          const session = yield* (yield* HeldSessions).create({
            cwd: folder,
            workspace,
            grant: ME_GRANT,
            readOutside: true,
          })
          yield* client.SendToSession({ id: session.id, text: "/conversation record" })
          const firings = yield* firingsWhen((view) =>
            view.firings.some((one) => one.status === "skipped"),
          )
          const events = yield* recorded(firings.length)
          // Mine, then those of the sessions the rule's runs opened: one deeper each time, until the
          // guards stop the chain, and never trusted again on the way.
          assert.deepStrictEqual(
            events.map((one) => [one.scope?.depth ?? 0, one.trust]),
            events.map((_, index) => [index, "outside"]),
          )
          assert.isTrue(events.slice(1).every((one) => one.scope?.cause !== undefined))
          const alone = firings.filter((one) => one.status === "launched")
          assert.isAbove(alone.length, 0)
          for (const firing of alone) {
            const run = yield* first(client.WatchRun({ id: firing.run ?? "" }))
            assert.strictEqual(run.grant.behind, "rule")
            assert.isTrue(run.readOutside)
            assert.deepStrictEqual(
              run.inputs.map((one) => [one.value, one.trust]),
              [["main", "outside"]],
            )
          }
        }),
      ),
  )

  it.live("alone, past its cap of the day, waits for me on what a session records", () =>
    withApp((workspace, folder) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* client.SetPreferences({
          patch: { automations: { ...DEFAULT_AUTOMATIONS, perRuleDay: 1 } },
        })
        yield* saveAlone(rule({ workspace, subject: { kind: "probe", name: "quiet" } }))
        const session = yield* (yield* HeldSessions).create({
          cwd: folder,
          workspace,
          grant: ME_GRANT,
        })
        yield* client.SendToSession({ id: session.id, text: "/conversation record" })
        const [once] = yield* firingsWhen((view) => view.firings[0]?.status === "launched")
        yield* first(client.WatchRun({ id: once?.run ?? "" }), ended)
        yield* client.SendToSession({ id: session.id, text: "/conversation record" })
        const firings = yield* firingsWhen(
          (view) => view.firings.length === 2 && view.firings.every((one) => one.run !== null),
        )
        const twice = firings.find((one) => one.id !== once?.id)
        assert.deepStrictEqual(
          [once?.mode, twice?.mode, keyOf(twice?.note)],
          ["alone", "ask", "core.triggers.note.capReached"],
        )
        assert.strictEqual(
          (yield* first(client.WatchRun({ id: twice?.run ?? "" }))).status,
          "queued",
        )
      }),
    ),
  )

  it.live("starts nothing on what a dry run records", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* triggersClient
        yield* client.SaveRule({ rule: rule({ workspace }), alone: null })
        const dry = yield* launch("tell", workspace, true)
        assert.strictEqual(dry.status, "succeeded", JSON.stringify(dry.error))
        yield* launch("tell", workspace)
        const [shadowed, real] = yield* recorded(2)
        assert.isTrue(shadowed?.scope?.shadow)
        // Read in order: the real one fired, the dry run's was passed over.
        const firings = yield* firingsWhen((view) => view.firings.length > 0)
        assert.deepStrictEqual(
          firings.map((one) => one.event.id),
          [real?.id],
        )
      }),
    ),
  )
})
