import {
  type ActionDef,
  type CatalogSnapshot,
  literal,
  NO_CHOICES,
  plan,
  type Run,
  renderTemplate,
  type Session,
  type Subject,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { HeldSessions, SessionSubagents } from "../../../src/server/sessions/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The subagents a session is offered, over WebSocket, the real app on a temporary home, its Claude
 * Code scripted. The repository `api` is in the person's home folder, added as a workspace. As the
 * plugin `probe`, the test registers a kind of target (things, each in that workspace), a kind of
 * action that works as a subagent, and one that does not.
 */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "daive-subagents-" }),
    )
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      yield* registerProbe(id)
      return yield* test(id)
    }).pipe(Effect.provide(TestApp({ home: `${root}/home` })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const thingKind = (workspace: string): TargetKind<{ readonly id: string }> => ({
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({
    id,
    label: `thing#${id}`,
    title: `Thing ${id}`,
    url: null,
    href: null,
    name: `thing-${id}`,
  }),
  values: () => ({}),
  branchOf: ({ id }) => `thing-${id}`,
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace }),
})

const THING: TargetRef = { kind: "probe.thing", id: "1" }

const definition = (
  name: string,
  bindings: ActionDef["bindings"],
  more: Partial<ActionDef> = {},
): ActionDef => ({
  name,
  label: literal(`The ${name}`),
  description: literal(`What ${name} does.`),
  inputs: [],
  outputs: [],
  bindings,
  effects: "read",
  issues: [],
  ...more,
})

/**
 * The kind `helper`, which works as a subagent: `open` opens a session that has subagents, `bare`
 * one that has none; `fix` works on a thing's branch; `tidy` on a workspace; `hidden` is never
 * offered (its `look` says so). Each is told its name and the label of its target.
 */
const helperKind: ActionKind = {
  kind: "helper",
  label: literal("Helper"),
  definitions: Stream.concat(
    Stream.make([
      definition("open", [{ kind: "probe.thing" }]),
      definition("bare", [{ kind: "probe.thing" }]),
      definition("fix", [{ kind: "probe.thing", inputs: { thing: { from: "target" } } }], {
        inputs: [{ name: "thing", type: { target: "probe.thing" }, label: literal("Thing") }],
        placement: { _tag: "TargetBranch" },
      }),
      definition("tidy", []),
      definition("hidden", [{ kind: "probe.thing" }]),
    ]),
    Stream.never,
  ),
  subagent: {
    look: (def) =>
      Effect.succeed(
        def.name === "hidden"
          ? null
          : { label: `The ${def.name}`, description: `What ${def.name} does.`, maxTurns: 5 },
      ),
    brief: (def, inputs) =>
      Effect.succeed(renderTemplate(`I am ${def.name} on {{ thing }}.`, inputs).text),
  },
  start: (scope) =>
    Effect.asVoid(
      Effect.orDie(scope.openSession(scope.run.subject.name === "open" ? { subagents: true } : {})),
    ),
}

/** A kind that is no subagent (a script's): never offered. */
const scriptKind: ActionKind = {
  kind: "probe_script",
  label: literal("Script"),
  definitions: Stream.concat(
    Stream.make([definition("list", [{ kind: "probe.thing" }])]),
    Stream.never,
  ),
  start: () => Effect.void,
}

const registerProbe = (workspace: string) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("probe", thingKind(workspace))
    // Published: what a session reads of its target's branch, without reading its source.
    yield* catalog.publish(
      "probe",
      "thing",
      Stream.concat(Stream.make([{ id: "1" }]), Stream.never),
    )
    yield* catalog.registerActionKind("probe", helperKind)
    yield* catalog.registerActionKind("probe", scriptKind)
  })

const OPEN: Subject = { kind: "helper", name: "open" }
const BARE: Subject = { kind: "helper", name: "bare" }

/** Launches `subject` on the thing as the launch dialog does, then the session its run opened. */
const sessionOfLaunch = (subject: Subject) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [THING] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* client.Launch({ request: planned.request })
    return yield* sessionOfRun(run.id)
  })

const sessionOfRun = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const run = yield* first(client.WatchRun({ id }), (one: Run) => one.sessions.length > 0)
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === run.sessions[0]),
    )
    const session = all.find((one) => one.id === run.sessions[0])
    if (session === undefined) return yield* Effect.die("no session")
    return session
  })

describe("the subagents of a session", () => {
  it.live(
    "a run's session is offered the subagents bound to its targets, never its own, a script or one its kind hides",
    () =>
      withApp((workspace) =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const session = yield* sessionOfLaunch(OPEN)
          const offered = yield* client.ListSessionSubagents({ id: session.id })
          assert.deepStrictEqual(
            offered.map((one) => one.key),
            ["bare", "fix"],
          )
          const fix = offered.find((one) => one.key === "fix")
          assert.deepStrictEqual(fix?.target, { kind: "probe.thing", id: "1", label: "thing#1" })
          // It works in the session's folder; as a run, it would get the thing's branch apart.
          assert.strictEqual(fix?.where.folder, session.cwd)
          assert.deepStrictEqual([fix?.where.wants, fix?.where.apart], ["thing-1", true])
          assert.isFalse(fix?.shadowed)

          // What it is told is read on its target now, with the session's own look of it.
          const held = yield* HeldSessions
          const subagents = yield* SessionSubagents
          const { session: now, spec } = yield* held.opened(session.id)
          assert.deepStrictEqual(yield* subagents.brief(now, spec, "fix"), {
            text: "I am fix on thing#1.",
            outside: false,
          })
          const all = yield* subagents.offered(now, spec)
          assert.isTrue(
            all.every((one) =>
              one.look.description.endsWith("Daive; the person confirms before it starts."),
            ),
          )
          assert.strictEqual(all.find((one) => one.key === "fix")?.look.maxTurns, 5)
          const gone = yield* Effect.flip(subagents.brief(now, spec, "open"))
          assert.deepStrictEqual(gone.message as unknown, {
            key: "core.sessions.subagentGone",
            params: { key: "open" },
          })

          // A session I open in the workspace: those bound to no kind.
          const mine = yield* client.CreateSession({ workspace })
          assert.deepStrictEqual(
            (yield* client.ListSessionSubagents({ id: mine.id })).map((one) => one.key),
            ["tidy"],
          )
        }),
      ),
  )

  it.live("a session that asked for none, or that nobody is behind, is offered none", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const bare = yield* sessionOfLaunch(BARE)
        assert.deepStrictEqual(yield* client.ListSessionSubagents({ id: bare.id }), [])

        // A plugin's trigger launches it alone: nobody is behind its session.
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("probe", {
          trigger: "nightly",
          subject: OPEN,
          targets: [THING],
        })
        const alone = yield* sessionOfRun(run.id)
        assert.strictEqual(alone.grant.behind, "nobody")
        assert.deepStrictEqual(yield* client.ListSessionSubagents({ id: alone.id }), [])

        const unknown = yield* Effect.flip(client.ListSessionSubagents({ id: "no-such-session" }))
        assert.strictEqual(unknown._tag, "Refused")
      }),
    ),
  )
})
