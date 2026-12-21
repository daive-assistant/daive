import { type ActionDef, literal, ME_GRANT } from "@daive/sdk/contracts"
import { type ActionKind, RunFailed, RunInterrupted, type TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher, RunLog, Runs, runsFacetOf } from "../../../src/server/runs/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { requestFor, runsApp, runsClient, withHome, workspaceAt } from "./runsKit.ts"

const ISSUE = { kind: "acme.issue", id: "7" } as const

const issueKind: TargetKind<{ readonly id: string }> = {
  kind: "issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({ id, label: `#${id}`, title: id, url: null, href: null, name: id }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace: "api" }),
}

const definition = (name: string, patch: Partial<ActionDef> = {}): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "acme.issue" }],
  effects: "read",
  issues: [],
  ...patch,
})

/** The one field of a text output. */
const TEXT = {
  name: "text",
  type: "markdown",
  label: literal("Text"),
  description: "What it found.",
} as const

/** A kind with a report that gives its output, one that forgets to, and two that end badly. */
const acme = (resumed: Array<string>): ActionKind => ({
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(
    Stream.make([
      definition("report", { outputs: [TEXT], output: { form: "text" } }),
      definition("forgetful", { outputs: [TEXT] }),
      definition("broken"),
      definition("cut"),
    ]),
    Stream.never,
  ),
  start: (scope) =>
    Effect.gen(function* () {
      switch (scope.run.subject.name) {
        case "report":
          yield* scope.log("reading the issue")
          yield* scope.output("text", "All green.")
          yield* scope.result({ verdict: "ok", summary: "Done", url: null })
          yield* scope.produced({ kind: "acme.issue", id: "8", label: "#8" })
          return
        case "broken":
          return yield* new RunFailed({ message: literal("exit 2") })
        case "cut":
          return yield* new RunInterrupted({ message: literal("out of budget") })
        default:
          return
      }
    }),
  resume: (scope) => Effect.sync(() => void resumed.push(scope.run.id)),
})

/** A kind whose body says what it does now, then waits for `release` before it clears the line. */
const live = (release: Deferred.Deferred<void>): ActionKind => ({
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(Stream.make([definition("live")]), Stream.never),
  start: (scope) =>
    Effect.gen(function* () {
      yield* scope.now(literal("Round 7 · 3 failed"))
      yield* Deferred.await(release)
      yield* scope.now(null)
    }),
  resume: () => Effect.void,
})

describe("the runs, over their RPCs and to a plugin", () => {
  it.live("a run's live line is in its lists and its record, until its body clears it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const release = yield* Deferred.make<void>()
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        yield* catalog.registerActionKind("acme", live(release))
        const client = yield* runsClient
        const request = yield* requestFor({ kind: "acme", name: "live" }, [ISSUE], workspaces)

        const { run } = yield* client.Launch({ request })
        assert.strictEqual(run.now, null)
        const listed = yield* first(
          client.WatchRuns({ target: ISSUE, limit: 10 }),
          (runs) => runs[0]?.now !== null,
        )
        assert.deepStrictEqual(listed[0]?.now, literal("Round 7 · 3 failed"))
        const read = yield* first(client.WatchRun({ id: run.id }), (it) => it.now !== null)
        assert.deepStrictEqual(read.now, literal("Round 7 · 3 failed"))

        yield* Deferred.succeed(release, undefined)
        const cleared = yield* first(
          client.WatchRuns({ target: ISSUE, limit: 10 }),
          (runs) => runs[0]?.status === "succeeded",
        )
        assert.strictEqual(cleared[0]?.now, null)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("launch as me, follow a run, its log and what ran on a target", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        yield* catalog.registerActionKind("acme", acme([]))
        const client = yield* runsClient
        const request = yield* requestFor({ kind: "acme", name: "report" }, [ISSUE], workspaces)

        const { run } = yield* client.Launch({ request })
        assert.deepStrictEqual(run.launchedBy, { _tag: "Me" })
        // The line of a list holds none of what only its page reads.
        assert.notProperty(run, "request")
        assert.notProperty(run, "grant")
        const done = yield* first(
          client.WatchRun({ id: run.id }),
          (it) => it.status === "succeeded",
        )
        // The launch of the web is mine, my gesture on it.
        assert.deepStrictEqual(done.grant, ME_GRANT)
        assert.deepStrictEqual(done.outputs, { text: "All green." })
        assert.deepStrictEqual(done.result, { verdict: "ok", summary: "Done", url: null })
        assert.deepStrictEqual(done.produced, [{ kind: "acme.issue", id: "8", label: "#8" }])
        assert.deepStrictEqual(done.outputForm, {
          form: { form: "text" },
          specs: [TEXT],
          version: null,
        })
        const chunk = yield* first(client.WatchRunLog({ id: run.id, from: 0 }))
        assert.deepStrictEqual(chunk, { offset: 0, text: "reading the issue\n" })

        const listed = yield* first(
          client.WatchRuns({ target: ISSUE, limit: 10 }),
          (runs) => runs[0]?.status === "succeeded",
        )
        assert.deepStrictEqual(
          listed.map((it) => it.id),
          [run.id],
        )
        const here = yield* client.ListRanHere({ target: ISSUE })
        assert.deepStrictEqual(
          here.runs.map((it) => it.id),
          [run.id],
        )
        // What it made is found from it too.
        const made = yield* client.ListRanHere({ target: { kind: "acme.issue", id: "8" } })
        assert.deepStrictEqual(
          made.runs.map((it) => it.id),
          [run.id],
        )

        const unknown = yield* Effect.flip(first(client.WatchRun({ id: "run-nobody" })))
        assert.strictEqual(keyOf(unknown.message), "core.run.unknown")
        const noLog = yield* Effect.flip(first(client.WatchRunLog({ id: "run-nobody", from: 0 })))
        assert.strictEqual(keyOf(noLog.message), "core.run.unknown")
        const stale = yield* Effect.flip(client.Launch({ request: { ...request, seen: "stale" } }))
        assert.deepStrictEqual(stale.needs, [{ _tag: "Changed" }])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a run fails with why, on its body's failure or a required output it never gave", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        const resumed: Array<string> = []
        yield* catalog.registerActionKind("acme", acme(resumed))
        const client = yield* runsClient
        const ended = (name: string) =>
          Effect.gen(function* () {
            const request = yield* requestFor({ kind: "acme", name }, [ISSUE], workspaces)
            const { run } = yield* client.Launch({ request })
            return yield* first(
              client.WatchRun({ id: run.id }),
              (it) => it.status === "failed" || it.status === "interrupted",
            )
          })

        const broken = yield* ended("broken")
        assert.deepStrictEqual(
          [broken.status, broken.error, broken.waitingForMe],
          ["failed", literal("exit 2"), true],
        )
        const forgetful = yield* ended("forgetful")
        assert.deepStrictEqual(
          [forgetful.status, keyOf(forgetful.error)],
          ["failed", "core.run.outputMissing"],
        )
        // Out of what waits for me, without resuming it; a run that runs is not.
        yield* client.DismissRun({ id: broken.id })
        assert.isFalse((yield* first(client.WatchRun({ id: broken.id }))).waitingForMe)

        // Its body says it may go on: interrupted, and its kind resumes it.
        const cut = yield* ended("cut")
        assert.deepStrictEqual(
          [cut.status, cut.error, cut.paused],
          ["interrupted", literal("out of budget"), false],
        )
        const again = yield* client.ResumeRun({ id: cut.id })
        assert.strictEqual(again.status, "running")
        const done = yield* first(
          client.WatchRun({ id: cut.id }),
          (it) => it.status === "succeeded",
        )
        assert.isNull(done.error)
        assert.deepStrictEqual(resumed, [cut.id])
        const refused = yield* Effect.flip(client.DismissRun({ id: cut.id }))
        assert.strictEqual(keyOf(refused.message), "core.run.notDismissable")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a plugin reads the runs through its facet, its triggers' too", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        yield* catalog.registerActionKind("acme", acme([]))
        const launcher = yield* Launcher
        const runs = runsFacetOf(yield* Runs, yield* RunLog, launcher.resume)

        const launched = yield* launcher.launchByTrigger("acme", {
          trigger: "nightly",
          subject: { kind: "acme", name: "report" },
          targets: [ISSUE],
        })
        assert.deepStrictEqual(launched.launchedBy, { _tag: "Trigger", trigger: "acme/nightly" })
        const listed = yield* first(runs.changes, (all) => all[0]?.status === "succeeded")
        assert.deepStrictEqual(
          listed.map((it) => it.id),
          [launched.id],
        )
        assert.deepStrictEqual((yield* runs.get(launched.id)).outputs, { text: "All green." })
        assert.strictEqual(yield* runs.log(launched.id), "reading the issue\n")
        assert.lengthOf(yield* runs.list({ status: ["succeeded"], limit: 5 }), 1)
        assert.lengthOf(yield* runs.list({ status: ["failed"], limit: 5 }), 0)
        // An unknown run is refused, its log too; a run that ended well does not resume.
        assert.strictEqual(
          keyOf((yield* Effect.flip(runs.log("run-nobody"))).message),
          "core.run.unknown",
        )
        assert.strictEqual(
          keyOf((yield* Effect.flip(runs.resume(launched.id))).message),
          "core.run.notResumable",
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})
