import { mkdirSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  admit,
  type LaunchRefused,
  literal,
  ME_GRANT,
  type Need,
  type OutputSpec,
  type PermissionMode,
  type Rule,
  type Run,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  OperationFailed,
  type OperationSpec,
  type RunBehind,
  RunFailed,
  type RunScope,
  type TargetKind,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Option, Stream, SubscriptionRef } from "effect"
import { Catalog, Operations } from "../../../src/server/catalog/index.ts"
import { Events } from "../../../src/server/events/index.ts"
import {
  Gate,
  Launcher,
  LOG_CAP,
  NOTES_ROOM,
  RunLog,
  RunStore,
  Runs,
} from "../../../src/server/runs/index.ts"
import { HeldSessions } from "../../../src/server/sessions/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import {
  type Launched,
  launch,
  onDisk,
  planFor,
  requestFor,
  runEnded,
  runOf,
  runsApp,
  runWhen,
  seen,
  withHome,
  workspaceAt,
} from "./runsKit.ts"

const ME = { _tag: "Me" } as const
const NEW_SESSION = { kind: "session", name: "new" } as const
const API = [{ kind: "workspace", id: "api" }] as const
const ISSUE = { kind: "acme.issue", id: "7" } as const

/** The runs a `Busy` names, else the tag of each need, for each launch that did not start. */
const busyOf = (launches: ReadonlyArray<Launched>) =>
  launches
    .filter((one) => one.outcome !== "started")
    .map((one) => one.needs.map((need) => (need._tag === "Busy" ? need.run : need._tag)))

/** Why the gate holds the run `id` now. */
const reasonsOf = (id: string) =>
  Effect.gen(function* () {
    const view = Option.getOrThrow(yield* Stream.runHead((yield* Gate).view))
    return admit(view.state, Date.now()).held.get(id) ?? []
  })

/** The runs of the launches that started. */
const startedOf = (launches: ReadonlyArray<Launched>) =>
  launches.filter((one) => one.outcome === "started").map(runOf)

const needKeys = (needs: ReadonlyArray<Need>) =>
  needs.map((need) =>
    need._tag === "NoWorkspace" || need._tag === "Checkout"
      ? `${need._tag}:${keyOf(need.reason)}`
      : need._tag,
  )

/** An issue of a tracker: its body is written by someone outside. */
const issueKind: TargetKind<{ readonly id: string }> = {
  kind: "issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  trust: "outside",
  fields: {
    body: { type: "text", label: literal("Body"), description: "Its body.", trust: "outside" },
  },
  identify: ({ id }) => ({ id, label: `#${id}`, title: id, url: null, href: null, name: id }),
  values: ({ id }) => ({ body: `the body of ${id}` }),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace: "api" }),
}

/** A definition of the kind `acme` on an issue, with no input of its own. */
const onIssue = (name: string, patch: Partial<ActionDef> = {}): ActionDef => ({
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

/** The kind `acme`: its definitions, and what each run of them does (by its action's name). */
const acmeKind = (
  definitions: ReadonlyArray<ActionDef>,
  bodies: Readonly<Record<string, ActionKind["start"]>>,
  more: Partial<ActionKind> = {},
): ActionKind => ({
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(Stream.make(definitions), Stream.never),
  start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
  ...more,
})

/** An action that reads an issue's body and opens one session, in the mode `mode`. */
const triage = (mode?: PermissionMode) =>
  acmeKind(
    [
      onIssue("triage", {
        inputs: [{ name: "body", type: "text", label: literal("Body") }],
        bindings: [{ kind: "acme.issue", inputs: { body: { from: "target", field: "body" } } }],
      }),
    ],
    {
      triage: (scope) =>
        Effect.asVoid(
          Effect.orDie(scope.openSession(mode === undefined ? {} : { permissionMode: mode })),
        ),
    },
  )

/** Registers the issue kind and `kind` as the plugin `acme`. */
const registerAcme = (kind: ActionKind) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("acme", issueKind)
    yield* catalog.registerActionKind("acme", kind)
  })

/** The events of the run `id`, the oldest first, once `count` of them are kept. */
const eventsOf = (id: string, count: number) =>
  Effect.gen(function* () {
    const events = yield* Events
    const view = yield* eventually(events.view({ ref: id }), (it) => it.events.length >= count)
    return [...view.events].reverse()
  })

/** The first session of the run `id`, once it has one. */
const sessionOf = (id: string) =>
  Effect.gen(function* () {
    const run = yield* runWhen(id, (it) => it.sessions.length > 0)
    return yield* (yield* HeldSessions).get(run.sessions[0] ?? "")
  })

const ruleOf = (patch: Partial<Rule> = {}): Rule => ({
  id: "r-1",
  name: "On a new issue",
  enabled: true,
  on: ["acme.issue.opened"],
  where: {},
  subject: { kind: "acme", name: "triage" },
  inputs: {},
  owner: "core",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
  ...patch,
})

describe("Launcher.launch", () => {
  it.live("two launches at once on a target an exclusive action holds: one starts", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        // A body that never ends: the first run holds the target.
        yield* registerAcme(
          acmeKind([onIssue("hold", { exclusive: true })], { hold: () => Effect.never }),
        )
        const request = yield* requestFor({ kind: "acme", name: "hold" }, [ISSUE], workspaces)
        const launcher = yield* Launcher
        const both = yield* Effect.all(
          [launch(launcher.launch(request, ME)), launch(launcher.launch(request, ME))],
          { concurrency: "unbounded" },
        )
        const started = startedOf(both)
        assert.strictEqual(started.length, 1)
        const other = both.find((one) => one.outcome !== "started")
        if (other?.outcome === "refused") {
          // The first still waited in the queue: the second is its double, refused.
          assert.deepStrictEqual(busyOf(both), [[started[0]?.id]])
          assert.strictEqual(keyOf(other.message), "core.launch.busy")
        } else {
          // The first had left the queue: the second waits for the target it holds.
          assert.strictEqual(other?.outcome, "held")
          assert.deepStrictEqual(yield* reasonsOf(runOf(other as Launched).id), [
            { _tag: "Target", run: started[0]?.id ?? "" },
          ])
        }
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a rule's launch is refused where its action already runs, checked with the launch", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        // Not exclusive: only a rule's launch alone is held by a run already there.
        yield* registerAcme(acmeKind([onIssue("watch")], { watch: () => Effect.never }))
        const subject = { kind: "acme", name: "watch" }
        const launcher = yield* Launcher
        const rule = ruleOf({ subject })
        const firing = { event: "ev-1", depth: 1, target: ISSUE, notTwice: true }

        // A launch of mine there first: the rule's is refused, naming my run.
        const mine = yield* launcher.launch(yield* requestFor(subject, [ISSUE], workspaces), ME)
        const refused = yield* launch(launcher.launchByRule(rule, firing))
        assert.strictEqual(refused.outcome, "refused")
        assert.deepStrictEqual(busyOf([refused]), [[mine.id]])
        // My go-ahead is not held by it.
        const released = yield* launcher.launchByRule(rule, {
          ...firing,
          released: true,
          notTwice: false,
        })
        assert.notStrictEqual(released.id, mine.id)

        // Two firings at once on another target: one launches, the other finds it there.
        const other = { ...firing, target: { kind: "acme.issue", id: "8" } }
        const both = yield* Effect.all(
          [
            launch(launcher.launchByRule(rule, { ...other, event: "ev-2" })),
            launch(launcher.launchByRule(rule, { ...other, event: "ev-3" })),
          ],
          { concurrency: "unbounded" },
        )
        const started = startedOf(both)
        assert.strictEqual(started.length, 1)
        assert.deepStrictEqual(busyOf(both), [[started[0]?.id]])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("refuses with Changed when what would run differs from what was seen", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const request = yield* requestFor(NEW_SESSION, API, workspaces)
        const launcher = yield* Launcher
        const refused = yield* Effect.flip(launcher.launch({ ...request, seen: "stale" }, ME))
        assert.deepStrictEqual(refused.needs, [{ _tag: "Changed" }])
        assert.strictEqual(keyOf(refused.message), "core.launch.changed")
        // A refusal leaves no run.
        assert.deepStrictEqual(yield* first((yield* Runs).changes({ limit: 5 })), [])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("refuses a workspace whose folder is gone, with why", () =>
    withHome((home, folder) => {
      const before = [workspaceAt("api", folder)]
      return requestFor(NEW_SESSION, API, before).pipe(
        Effect.provide(runsApp(home, before)),
        Effect.scoped,
        // The same request, on a Daive where the workspace's folder is gone.
        Effect.flatMap((request) =>
          Effect.gen(function* () {
            const refused = yield* Effect.flip((yield* Launcher).launch(request, ME))
            assert.deepStrictEqual(needKeys(refused.needs), [
              "NoWorkspace:core.launch.workspaceUnavailable",
            ])
            assert.strictEqual(keyOf(refused.message), "core.launch.refused")
          }).pipe(
            Effect.provide(runsApp(home, [workspaceAt("api", folder, false)])),
            Effect.scoped,
          ),
        ),
      )
    }),
  )

  it.live("refuses a subject the catalog does not hold", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        const refused = yield* Effect.flip(
          (yield* Launcher).launch(
            {
              subject: { kind: "acme", name: "gone" },
              targets: {},
              inputs: {},
              workspace: null,
              seen: "",
            },
            ME,
          ),
        )
        assert.strictEqual(keyOf(refused.message), "core.launch.unknownAction")
      }).pipe(Effect.provide(runsApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("creates an isolated worktree, and runs the session in it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        const request = yield* requestFor({ kind: "session", name: "isolated" }, API, workspaces, {
          name: "AMP-12",
        })
        const run = yield* (yield* Launcher).launch(request, ME)
        assert.deepStrictEqual(run.placement.checkout, {
          _tag: "Isolated",
          name: "amp-12",
          branch: "amp-12",
          base: null,
        })
        // Kept before its body starts: queued, then on its way.
        assert.strictEqual(run.status, "queued")
        const done = yield* runEnded(run.id)
        assert.strictEqual(done.status, "succeeded")
        assert.strictEqual(done.placement.path, join(folder, ".claude/worktrees/amp-12"))
        assert.deepStrictEqual(kept.placed.at(-1), run.placement.checkout)
        const session = yield* (yield* HeldSessions).get(done.sessions[0] ?? "")
        assert.strictEqual(session.cwd, done.placement.path)
        assert.deepStrictEqual(session.worktree, {
          path: done.placement.path,
          branch: "amp-12",
          owned: true,
        })
        // Claude Code runs the workspace's own configuration, never what the branch carries.
        yield* (yield* HeldSessions).send(session.id, "hi")
        const opened = kept.claude.opened.findLast((one) => one.sessionId === session.id)
        assert.strictEqual(opened?.cwd, done.placement.path)
        assert.strictEqual(opened?.configRoot, folder)
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("opens a new session with the mode, model and effort of Settings › Sessions", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        const preferences = yield* Preferences
        yield* preferences.set({
          sessions: { ...(yield* preferences.get).sessions, permissionMode: "plan", model: "opus" },
        })
        // The dialog prefills them: the definition's defaults follow the settings.
        yield* first((yield* Catalog).snapshot, (snapshot) =>
          snapshot.launchables.some(
            (one) =>
              one.subject.kind === "session" &&
              one.subject.name === "new" &&
              one.inputs.some((input) => input.name === "mode" && input.default === "plan"),
          ),
        ).pipe(Effect.timeout("5 seconds"))
        const run = yield* (yield* Launcher).launch(
          yield* requestFor(NEW_SESSION, API, workspaces),
          ME,
        )
        const done = yield* runWhen(run.id, (it) => it.status === "succeeded")
        const session = yield* (yield* HeldSessions).get(done.sessions[0] ?? "")
        assert.strictEqual(session.permissionMode, "plan")
        assert.strictEqual(session.model, "opus")
        // I opened it myself: no origin to show, the run is still known.
        assert.isNull(session.origin)
        assert.strictEqual(session.run, run.id)
        // Its run succeeded at once: no "done" notice for a session I am looking at.
        assert.deepStrictEqual(kept.notices, [])
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("opens a new session with the mode and model chosen in the dialog, or in a copy", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const chosen = yield* planFor(NEW_SESSION, API, workspaces, {
          mode: "auto",
          model: "sonnet",
        })
        assert.deepStrictEqual(chosen.placement?.checkout, { _tag: "Main" })
        if (chosen.request === null) throw new Error(JSON.stringify(chosen.needs))
        const run = yield* (yield* Launcher).launch(chosen.request, ME)
        const done = yield* runWhen(run.id, (it) => it.status === "succeeded")
        const session = yield* (yield* HeldSessions).get(done.sessions[0] ?? "")
        assert.strictEqual(session.permissionMode, "auto")
        assert.strictEqual(session.model, "sonnet")
        // Claude Code's own model: none is set.
        const own = yield* planFor(NEW_SESSION, API, workspaces, { model: "default" })
        assert.strictEqual(own.request?.inputs.model, "default")
        // The switch on: a copy of its own, named after the session.
        const copy = yield* planFor(NEW_SESSION, API, workspaces, {
          name: "AMP-12",
          isolated: true,
        })
        assert.strictEqual(copy.placement?.checkout?._tag, "Isolated")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("records what happened to a run as the core's events, scoped by it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const run = yield* (yield* Launcher).launch(
          yield* requestFor(NEW_SESSION, API, workspaces),
          ME,
        )
        yield* runWhen(run.id, (it) => it.status === "succeeded")
        // Recorded just after the run changed.
        const events = yield* eventsOf(run.id, 3)
        assert.deepStrictEqual(
          events.map((event) => event.name),
          ["core.run.queued", "core.run.started", "core.run.succeeded"],
        )
        for (const event of events) {
          assert.deepStrictEqual(event.scope, { run: run.id, root: run.id })
          assert.deepStrictEqual(
            [event.source.owner, event.source.href, event.trust],
            ["core", `/runs/${run.id}`, "own"],
          )
        }
        assert.deepStrictEqual(yield* (yield* RunStore).scopeOf(run.id), {
          run: run.id,
          root: run.id,
        })
        assert.isNull(yield* (yield* RunStore).scopeOf("run-nobody"))
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

describe("the sessions a run opens", () => {
  it.live("start marked once the run read outside text, with the run as their origin", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        yield* registerAcme(triage())
        const request = yield* requestFor({ kind: "acme", name: "triage" }, [ISSUE], workspaces)
        const run = yield* (yield* Launcher).launch(request, ME)
        const done = yield* runEnded(run.id)
        assert.strictEqual(done.status, "succeeded")
        assert.isTrue(done.readOutside)
        assert.deepStrictEqual(done.targets, {
          target: [{ kind: "acme.issue", id: "7", label: "#7" }],
        })
        const session = yield* (yield* HeldSessions).get(done.sessions[0] ?? "")
        assert.isTrue(session.readOutside)
        assert.strictEqual(session.run, run.id)
        assert.deepStrictEqual(
          [session.origin?.plugin, session.origin?.kind, session.origin?.href],
          ["core", "run", `/runs/${run.id}`],
        )
        // What it read outside marks what it records, and it says it is done, by reference.
        const events = yield* eventsOf(run.id, 3)
        assert.strictEqual(events.find((it) => it.name === "core.run.succeeded")?.trust, "outside")
        assert.deepStrictEqual(
          kept.notices.map((notice) => [notice.kind, notice.key, notice.href]),
          [["run.succeeded", `run:${run.id}`, `/runs/${run.id}`]],
        )
        // The operations' tools read the run: a session it opened need not name its target.
        assert.deepStrictEqual(yield* (yield* Operations).runTargets(run.id), [
          { kind: "acme.issue", id: "7", label: "#7" },
        ])
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("carry the grant of their run: nobody, the rule or me behind them", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(triage())
        const request = yield* requestFor({ kind: "acme", name: "triage" }, [ISSUE], workspaces)
        const launcher = yield* Launcher
        const opened = (launched: Effect.Effect<Run, LaunchRefused>) =>
          Effect.flatMap(launched, (run) =>
            Effect.map(sessionOf(run.id), (session) => [run.grant, session.grant]),
          )
        // A plugin's trigger: nobody behind it.
        const alone = yield* opened(
          launcher.launchByTrigger("acme", {
            trigger: "t1",
            subject: { kind: "acme", name: "triage" },
            targets: [ISSUE],
          }),
        )
        assert.strictEqual(alone[1]?.behind, "nobody")
        assert.deepStrictEqual(alone[1], alone[0])
        // A rule I saved, fired alone: the rule behind it.
        const saved = yield* opened(
          launcher.launchByRule(ruleOf(), { event: "e-1", depth: 1, target: ISSUE }),
        )
        assert.strictEqual(saved[1]?.behind, "rule")
        assert.deepStrictEqual(saved[1], saved[0])
        const mine = yield* opened(launcher.launch(request, ME))
        assert.deepStrictEqual(mine, [ME_GRANT, ME_GRANT])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live(
    "get my default mode at most when a rule launched the run alone, whatever its kind asks for",
    () =>
      withHome((home, folder) => {
        const workspaces = [workspaceAt("api", folder)]
        return Effect.gen(function* () {
          // The kind asks for the mode that does the most without me.
          yield* registerAcme(triage("auto"))
          const launcher = yield* Launcher
          const firing = { event: "ev-1", depth: 1, target: ISSUE }
          const modeOf = (run: Run) => Effect.map(sessionOf(run.id), (it) => it.permissionMode)

          // Alone: my default mode (`default`, as a Daive never set up), not the kind's.
          const alone = yield* launcher.launchByRule(ruleOf(), firing)
          assert.deepStrictEqual(alone.launchedBy, {
            _tag: "Rule",
            rule: "core/r-1",
            event: "ev-1",
            depth: 1,
            name: "On a new issue",
          })
          // The rule behind it, my default mode of that moment at most, no gesture of mine.
          assert.deepStrictEqual(alone.grant, {
            behind: "rule",
            maxMode: "default",
            depth: 16,
            starts: 1000,
            budgetUsd: null,
            shadow: false,
            gesture: false,
          })
          assert.strictEqual(yield* modeOf(alone), "default")

          // I gave the go-ahead myself: the kind's own mode. (Another event: the same one would
          // give the run it already made.)
          const released = yield* launcher.launchByRule(ruleOf(), {
            ...firing,
            event: "ev-3",
            released: true,
          })
          assert.strictEqual(
            released.launchedBy._tag === "Rule" && released.launchedBy.released,
            true,
          )
          assert.deepStrictEqual(released.grant, ME_GRANT)
          assert.strictEqual(yield* modeOf(released), "auto")

          // My own launch too.
          const request = yield* requestFor({ kind: "acme", name: "triage" }, [ISSUE], workspaces)
          assert.strictEqual(yield* modeOf(yield* launcher.launch(request, ME)), "auto")

          // My default follows Settings › Sessions: the cap is what I chose there.
          const preferences = yield* Preferences
          yield* preferences.set({
            sessions: { ...(yield* preferences.get).sessions, permissionMode: "acceptEdits" },
          })
          const later = yield* launcher.launchByRule(ruleOf(), { ...firing, event: "ev-2" })
          assert.strictEqual(yield* modeOf(later), "acceptEdits")
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )

  it.live("get my default mode at most in a plugin's trigger's run, which nobody launched", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(triage("auto"))
        const run = yield* (yield* Launcher).launchByTrigger("acme", {
          trigger: "nightly",
          subject: { kind: "acme", name: "triage" },
          targets: [ISSUE],
        })
        assert.deepStrictEqual([run.grant.behind, run.grant.maxMode], ["nobody", "default"])
        const session = yield* sessionOf(run.id)
        assert.deepStrictEqual(
          [session.permissionMode, session.grant.behind],
          ["default", "nobody"],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("of a plugin's rule launched alone are capped, with the rule behind them", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(triage("auto"))
        const launcher = yield* Launcher
        const theirs = ruleOf({ owner: "acme" })
        const firing = { event: "ev-1", depth: 1, target: ISSUE }

        // A plugin's rule that fired alone (only my yes lets one): the rule behind it, as one of
        // mine, never nobody; capped to my default mode, its writes asking me.
        const alone = yield* launcher.launchByRule(theirs, firing)
        assert.deepStrictEqual(alone.launchedBy, {
          _tag: "Rule",
          rule: "acme/r-1",
          event: "ev-1",
          depth: 1,
          name: "On a new issue",
        })
        assert.deepStrictEqual([alone.grant.behind, alone.grant.gesture], ["rule", false])
        const session = yield* sessionOf(alone.id)
        assert.deepStrictEqual([session.permissionMode, session.grant.behind], ["default", "rule"])

        // My go-ahead is mine: the kind's own mode.
        const released = yield* launcher.launchByRule(theirs, {
          ...firing,
          event: "ev-2",
          released: true,
        })
        assert.deepStrictEqual(released.grant, ME_GRANT)
        assert.strictEqual((yield* sessionOf(released.id)).permissionMode, "auto")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("of the core's own action are capped as any other, when a rule launched it alone", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const rule = ruleOf({ subject: NEW_SESSION, inputs: { mode: "auto" }, workspace: "api" })
        const run = yield* (yield* Launcher).launchByRule(rule, {
          event: "ev-1",
          depth: 1,
          target: null,
          workspace: "api",
        })
        assert.deepStrictEqual(run.targets, {
          target: [{ kind: "workspace", id: "api", label: "api" }],
        })
        assert.strictEqual((yield* sessionOf(run.id)).permissionMode, "default")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

describe("launches with no dialog", () => {
  it.live("a plugin's trigger launches alone, under its id, nobody behind it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(triage())
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("acme", {
          trigger: "nightly",
          subject: { kind: "acme", name: "triage" },
          targets: [ISSUE],
        })
        assert.deepStrictEqual(run.launchedBy, { _tag: "Trigger", trigger: "acme/nightly" })
        assert.strictEqual(run.grant.behind, "nobody")
        assert.strictEqual((yield* runEnded(run.id)).status, "succeeded")
        // A plan that needs something only I can give is refused with its needs.
        const refused = yield* Effect.flip(
          launcher.launchByTrigger("acme", {
            trigger: "nightly",
            subject: { kind: "acme", name: "triage" },
            targets: [],
          }),
        )
        assert.deepStrictEqual(needKeys(refused.needs), ["Target"])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a rule's run on an event written outside starts marked", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(acmeKind([onIssue("look")], {}))
        const run = yield* (yield* Launcher).launchByRule(
          ruleOf({ subject: { kind: "acme", name: "look" } }),
          { event: "ev-1", depth: 2, target: ISSUE, outside: true },
        )
        assert.isTrue(run.readOutside)
        assert.deepStrictEqual(yield* (yield* RunStore).scopeOf(run.id), {
          run: run.id,
          root: run.id,
          cause: "ev-1",
          depth: 2,
        })
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

/** The issue's one write, and what it wrote. */
const moveFunction = (written: Array<string>): OperationSpec<{ readonly id: string }> => ({
  id: "move",
  kind: "issue",
  label: literal("Move"),
  description: "Moves an issue.",
  inputs: [{ name: "state", type: "string", label: literal("State") }],
  outputs: [],
  effect: "write",
  trust: "own",
  run: (issue, input) =>
    Effect.sync(() => {
      written.push(`${issue.id}:${input.state}`)
      return {}
    }),
})

/** The run `id` once it waits for my yes, and its card. */
const asking = (id: string) =>
  Effect.map(
    runWhen(id, (it) => it.waits.some((wait) => wait._tag === "Confirm")),
    (run) => {
      const wait = run.waits.find((it) => it._tag === "Confirm")
      if (wait?._tag !== "Confirm") throw new Error("no confirmation")
      return { run, wait }
    },
  )

describe("an action its kind does not list", () => {
  const DRAFT = { kind: "acme", name: "draft" } as const

  it.live("is launched by me alone: never by a rule, a trigger or a step", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* registerAcme(
          acmeKind(
            [onIssue("other")],
            {},
            { unlisted: Stream.concat(Stream.make([onIssue("draft")]), Stream.never) },
          ),
        )
        yield* first((yield* Catalog).snapshot, (one) => one.unlisted.length === 1)
        const launcher = yield* Launcher
        const mine = yield* launcher.launch(yield* requestFor(DRAFT, [ISSUE], workspaces), ME)
        assert.deepStrictEqual(
          [mine.subject, mine.label, (yield* runEnded(mine.id)).status],
          [DRAFT, literal("draft"), "succeeded"],
        )

        const refused = yield* Effect.all([
          Effect.flip(
            launcher.launchByTrigger("acme", { trigger: "t", subject: DRAFT, targets: [ISSUE] }),
          ),
          // My go-ahead for a firing does not make it mine.
          Effect.flip(
            launcher.launchByRule(ruleOf({ subject: DRAFT }), {
              event: "ev-1",
              depth: 1,
              target: ISSUE,
              released: true,
            }),
          ),
          Effect.flip(
            launcher.launchChild(mine.id, {
              subject: DRAFT,
              targets: [ISSUE],
              inputs: {},
              place: "parent",
              step: "x",
            }),
          ),
        ])
        assert.deepStrictEqual(
          refused.map((one) => [keyOf(one.message), one.needs.length]),
          refused.map(() => ["core.launch.unlistedAction", 0]),
        )
        assert.lengthOf(yield* first((yield* Runs).changes({ limit: 5 })), 1)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("may go while its run goes on: the run keeps its outputs and its end", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const left = yield* Deferred.make<void>()
        const trying = yield* SubscriptionRef.make<ReadonlyArray<ActionDef>>([
          onIssue("draft", {
            outputs: [
              { name: "note", type: "string", label: literal("Note"), description: "Its note." },
            ],
          }),
        ])
        const body = (scope: RunScope) =>
          Deferred.await(left).pipe(Effect.andThen(scope.output("note", "kept")))
        yield* registerAcme(
          acmeKind(
            [],
            { draft: body },
            { unlisted: SubscriptionRef.changes(trying), cancel: body },
          ),
        )
        const { snapshot } = yield* Catalog
        yield* first(snapshot, (one) => one.unlisted.length === 1)
        const launcher = yield* Launcher
        const request = yield* requestFor(DRAFT, [ISSUE], workspaces)
        const run = yield* launcher.launch(request, ME)
        const abandoned = yield* launcher.launch(request, ME)
        yield* runWhen(run.id, (one) => one.status === "running")
        yield* runWhen(abandoned.id, (one) => one.status === "running")

        yield* SubscriptionRef.set(trying, [])
        yield* first(snapshot, (one) => one.unlisted.length === 0)
        // Its abandon path reads what it declared too, though it starts after it is gone.
        yield* launcher.abandon(abandoned.id)
        yield* Deferred.succeed(left, undefined)
        const done = yield* runEnded(run.id)
        assert.deepStrictEqual([done.status, done.outputs.note], ["succeeded", "kept"])
        const cancelled = yield* runWhen(abandoned.id, (one) => one.status === "cancelled")
        assert.strictEqual(cancelled.outputs.note, "kept")
        assert.strictEqual(keyOf(cancelled.error), "core.run.abandoned")
        // Gone, it is launched no more.
        const refused = yield* Effect.flip(launcher.launch(request, ME))
        assert.strictEqual(keyOf(refused.message), "core.launch.unknownAction")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

describe("a function a run's body calls", () => {
  /** A kind whose body moves its issue, and says how that went. */
  const mover = (said: Array<string>) =>
    acmeKind([onIssue("move", { effects: "external" })], {
      move: (scope) =>
        scope.call({ function: "acme.move", inputs: { state: "started" } }).pipe(
          Effect.match({
            onSuccess: (done) => void said.push(`done:${done.preview?.operation}`),
            onFailure: (failed) => void said.push(`${failed._tag}:${keyOf(failed.message)}`),
          }),
        ),
    })

  it.live("asks me before a write leaves, each time, and writes nothing on my no", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        const written: Array<string> = []
        const said: Array<string> = []
        yield* registerAcme(mover(said))
        // A function with no preview of its own: the core's is shown.
        yield* (yield* Catalog).registerFunction("acme", moveFunction(written))
        const launcher = yield* Launcher
        const request = yield* requestFor({ kind: "acme", name: "move" }, [ISSUE], workspaces)

        const yes = yield* launcher.launch(request, ME)
        const first = yield* asking(yes.id)
        assert.deepStrictEqual([first.run.status, first.run.waitingForMe], ["waiting", true])
        assert.deepStrictEqual(
          [first.wait.preview.operation, first.wait.preview.target, first.wait.preview.facts],
          [
            "acme.move",
            { kind: "acme.issue", id: "7", label: "#7" },
            [{ label: literal("State"), value: "started" }],
          ],
        )
        assert.deepStrictEqual(written, [])
        const told = yield* eventually(
          Effect.sync(() => kept.notices.at(-1)),
          (notice) => notice !== undefined,
        )
        assert.deepStrictEqual([told?.kind, told?.key], ["run.waiting", `run:${yes.id}`])
        yield* launcher.answerWait(yes.id, first.wait.id, { _tag: "Confirm", allow: true })
        const done = yield* runEnded(yes.id)
        assert.deepStrictEqual([done.status, done.waits], ["succeeded", []])
        assert.deepStrictEqual([written, said], [["7:started"], ["done:acme.move"]])
        // Answered: it no longer waits for an answer.
        const again = yield* Effect.flip(
          launcher.answerWait(yes.id, first.wait.id, { _tag: "Confirm", allow: true }),
        )
        assert.strictEqual(keyOf(again), "core.run.noSuchWait")

        // The next one asks again: nothing is allowed once and for all.
        const no = yield* launcher.launch(request, ME)
        const second = yield* asking(no.id)
        yield* launcher.answerWait(no.id, second.wait.id, { _tag: "Confirm", allow: false })
        yield* runEnded(no.id)
        assert.deepStrictEqual(written, ["7:started"])
        assert.strictEqual(said.at(-1), "OperationCancelled:core.targets.operationCancelled")
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("asks me too when nobody launched the run: the card waits for my yes", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const written: Array<string> = []
        const said: Array<string> = []
        yield* registerAcme(mover(said))
        yield* (yield* Catalog).registerFunction("acme", moveFunction(written))
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("acme", {
          trigger: "nightly",
          subject: { kind: "acme", name: "move" },
          targets: [ISSUE],
        })
        assert.strictEqual(run.grant.behind, "nobody")
        const asked = yield* asking(run.id)
        assert.isTrue(asked.run.waitingForMe)
        assert.deepStrictEqual(written, [])
        yield* launcher.answerWait(run.id, asked.wait.id, { _tag: "Confirm", allow: true })
        assert.strictEqual((yield* runEnded(run.id)).status, "succeeded")
        assert.deepStrictEqual([written, said], [["7:started"], ["done:acme.move"]])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("asks nothing for a write approved beforehand, and logs who said yes to each", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const written: Array<string> = []
        const said: Array<string> = []
        const previewed: Array<string> = []
        const write = moveFunction(written)
        const move = (scope: RunScope, fn: string, approved?: boolean) =>
          scope
            .call({
              function: fn,
              inputs: { state: "started" },
              ...(approved === undefined ? {} : { approved }),
            })
            .pipe(
              Effect.match({
                onSuccess: (done) => void said.push(`done:${done.preview?.operation ?? "unasked"}`),
                onFailure: (failed) => void said.push(`${failed._tag}:${keyOf(failed.message)}`),
              }),
            )
        yield* registerAcme(
          acmeKind([onIssue("move", { effects: "external" })], {
            move: (scope) =>
              Effect.gen(function* () {
                yield* move(scope, "acme.peek", true)
                yield* move(scope, "acme.move", true)
                // Not approved is asked, as one the kind says nothing of.
                yield* move(scope, "acme.move", false)
                yield* move(scope, "acme.move")
                // What a session may be offered is nothing a body reaches, approved or not.
                yield* move(scope, "acme.tool", true)
              }),
          }),
        )
        const catalog = yield* Catalog
        yield* catalog.registerFunction("acme", {
          ...write,
          confirm: {
            preview: (issue) =>
              Effect.sync(() => {
                previewed.push(issue.id)
                return {
                  operation: "acme.move",
                  label: literal("Move"),
                  target: null,
                  text: "the words it sends",
                  facts: [],
                }
              }),
          },
        })
        yield* catalog.registerFunction("acme", { ...write, id: "peek", effect: "read" })
        yield* catalog.registerOperation("acme", { ...write, id: "tool" })
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("acme", {
          trigger: "nightly",
          subject: { kind: "acme", name: "move" },
          targets: [ISSUE],
        })
        const second = yield* asking(run.id)
        // The read and the approved write went without me, and without a preview.
        assert.deepStrictEqual([written.length, previewed.length], [2, 1])
        yield* launcher.answerWait(run.id, second.wait.id, { _tag: "Confirm", allow: true })
        const third = yield* eventually(asking(run.id), (it) => it.wait.id !== second.wait.id)
        yield* launcher.answerWait(run.id, third.wait.id, { _tag: "Confirm", allow: false })
        yield* runEnded(run.id)
        assert.strictEqual(written.length, 3)
        assert.deepStrictEqual(said, [
          "done:unasked",
          "done:unasked",
          "done:acme.move",
          "OperationCancelled:core.targets.operationCancelled",
          "OperationFailed:core.targets.functionUnknown",
        ])
        // One line per write that left, on its target: never what it sent, nothing for a no.
        assert.strictEqual(
          yield* (yield* RunLog).read(run.id),
          "[daive] write acme.move on #7: approved beforehand\n[daive] write acme.move on #7: confirmed\n",
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live(
    "tells its kind a write is about to leave: after my yes and its line, before it goes",
    () =>
      withHome((home, folder) => {
        const workspaces = [workspaceAt("api", folder)]
        return Effect.gen(function* () {
          const happened: Array<string> = []
          const logs = yield* RunLog
          yield* registerAcme(
            acmeKind([onIssue("move", { effects: "external" })], {
              move: (scope) =>
                Effect.gen(function* () {
                  const leaving = (name: string) =>
                    Effect.gen(function* () {
                      // What the log said when the kind was told: its line, and no more.
                      const lines = (yield* logs.read(scope.run.id)).split("\n").filter(Boolean)
                      happened.push(`${name}:leaving:${lines.length}`)
                    })
                  const move = (name: string, fn: string, approved: boolean) =>
                    Effect.ignore(
                      scope.call({
                        function: fn,
                        inputs: { state: "started" },
                        approved,
                        leaving: leaving(name),
                      }),
                    )
                  yield* move("approved", "acme.move", true)
                  yield* move("asked", "acme.move", false)
                  yield* move("said no", "acme.move", false)
                  yield* move("read", "acme.peek", false)
                }),
            }),
          )
          const catalog = yield* Catalog
          yield* catalog.registerFunction("acme", {
            ...moveFunction([]),
            run: (issue) =>
              Effect.sync(() => {
                happened.push(`sent:${issue.id}`)
                return {}
              }),
          })
          yield* catalog.registerFunction("acme", {
            ...moveFunction([]),
            id: "peek",
            effect: "read",
          })
          const launcher = yield* Launcher
          const run = yield* launcher.launchByTrigger("acme", {
            trigger: "nightly",
            subject: { kind: "acme", name: "move" },
            targets: [ISSUE],
          })
          // Approved beforehand: told, then it leaves, with no card.
          const yes = yield* asking(run.id)
          assert.deepStrictEqual(happened, ["approved:leaving:1", "sent:7"])
          // Asked: nothing is told while the card waits.
          assert.strictEqual(happened.length, 2)
          yield* launcher.answerWait(run.id, yes.wait.id, { _tag: "Confirm", allow: true })
          const no = yield* eventually(asking(run.id), (it) => it.wait.id !== yes.wait.id)
          yield* launcher.answerWait(run.id, no.wait.id, { _tag: "Confirm", allow: false })
          yield* runEnded(run.id)
          // The no told nothing and sent nothing; the read is no write, it is never told.
          assert.deepStrictEqual(happened, [
            "approved:leaving:1",
            "sent:7",
            "asked:leaving:2",
            "sent:7",
          ])
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )

  it.live("tells its kind nothing of a write that cannot be logged, which never leaves", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const told: Array<string> = []
        const logs = yield* RunLog
        yield* registerAcme(
          acmeKind([onIssue("move", { effects: "external" })], {
            move: (scope) =>
              Effect.gen(function* () {
                yield* scope.log("x".repeat(LOG_CAP))
                yield* logs.note(scope.run.id, "y".repeat(NOTES_ROOM - 9))
                yield* Effect.ignore(
                  scope.call({
                    function: "acme.move",
                    inputs: { state: "started" },
                    approved: true,
                    leaving: Effect.sync(() => void told.push("leaving")),
                  }),
                )
              }),
          }),
        )
        yield* (yield* Catalog).registerFunction("acme", moveFunction([]))
        const launcher = yield* Launcher
        const request = yield* requestFor({ kind: "acme", name: "move" }, [ISSUE], workspaces)
        yield* runEnded((yield* launcher.launch(request, ME)).id)
        assert.deepStrictEqual(told, [])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("sends no write when the run's log has no room left to say so", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const written: Array<string> = []
        const said: Array<string> = []
        const logs = yield* RunLog
        yield* registerAcme(
          acmeKind([onIssue("move", { effects: "external" })], {
            move: (scope) =>
              Effect.gen(function* () {
                // What it printed, then Daive's own lines, fill the log to the last byte.
                yield* scope.log("x".repeat(LOG_CAP))
                yield* logs.note(scope.run.id, "y".repeat(NOTES_ROOM - 9))
                yield* scope
                  .call({ function: "acme.move", inputs: { state: "started" }, approved: true })
                  .pipe(
                    Effect.match({
                      onSuccess: () => void said.push("done"),
                      onFailure: (failed) =>
                        void said.push(`${failed._tag}:${keyOf(failed.message)}`),
                    }),
                  )
              }),
          }),
        )
        yield* (yield* Catalog).registerFunction("acme", moveFunction(written))
        const launcher = yield* Launcher
        const request = yield* requestFor({ kind: "acme", name: "move" }, [ISSUE], workspaces)
        const run = yield* launcher.launch(request, ME)
        yield* runEnded(run.id)
        assert.deepStrictEqual(
          [written, said],
          [[], ["OperationFailed:core.targets.writeNotLogged"]],
        )
        assert.notInclude(yield* logs.read(run.id), "write acme.move")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("takes for made the output that is a target, never an object that looks like one", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const said = { kind: "bug", id: "8", label: "Off by one" }
        const made = { kind: "acme.issue", id: "8", label: "#8" }
        const output = (name: string, type: OutputSpec["type"]): OutputSpec => ({
          name,
          type,
          label: literal(name),
          description: name,
        })
        yield* registerAcme(
          acmeKind(
            [
              onIssue("find", {
                outputs: [
                  output("finding", { record: { kind: "string", id: "string", label: "string" } }),
                  output("made", { target: "acme.issue" }),
                ],
              }),
            ],
            {
              find: (scope) =>
                Effect.andThen(scope.output("finding", said), scope.output("made", made)),
            },
          ),
        )
        const run = yield* (yield* Launcher).launch(
          yield* requestFor({ kind: "acme", name: "find" }, [ISSUE], workspaces),
          ME,
        )
        const done = yield* runEnded(run.id)
        assert.deepStrictEqual(done.outputs, { finding: said, made })
        assert.deepStrictEqual(done.produced, [made])
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live(
    "marks the run by what it returns, and links what a write that failed part way made",
    () =>
      withHome((home, folder) => {
        const workspaces = [workspaceAt("api", folder)]
        return Effect.gen(function* () {
          const made = { kind: "acme.issue", id: "8", label: "#8" }
          yield* registerAcme(
            acmeKind([onIssue("move", { effects: "external" })], {
              move: (scope) =>
                Effect.ignore(scope.call({ function: "acme.split", inputs: {}, approved: true })),
            }),
          )
          yield* (yield* Catalog).registerFunction("acme", {
            ...moveFunction([]),
            id: "split",
            inputs: [],
            outputs: [
              {
                name: "made",
                type: { target: "acme.issue" },
                label: literal("Made"),
                description: "What it made.",
                trust: "outside",
              },
            ],
            run: () =>
              Effect.fail(
                new OperationFailed({ message: literal("no"), reason: "no", partial: { made } }),
              ),
          })
          const run = yield* (yield* Launcher).launch(
            yield* requestFor({ kind: "acme", name: "move" }, [ISSUE], workspaces),
            ME,
          )
          const done = yield* runEnded(run.id)
          assert.deepStrictEqual([done.produced, done.readOutside], [[made], true])
          // Its line was kept before it was sent; the next says it failed, never why nor what.
          assert.strictEqual(
            yield* (yield* RunLog).read(run.id),
            "[daive] write acme.split on #7: approved beforehand\n[daive] write acme.split on #7: failed\n",
          )
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )
})

describe("the steps of a run", () => {
  it.live(
    "are runs of their own: in their parent's folder, its grant narrowed, marked as it is",
    () =>
      withHome((home, folder) => {
        const workspaces = [workspaceAt("api", folder)]
        return Effect.gen(function* () {
          const children: Array<Run> = []
          const opened: Array<RunBehind> = []
          const sessions = yield* HeldSessions
          const child = (scope: RunScope, step: string) =>
            scope.children
              .launch({
                subject: { kind: "acme", name: "step" },
                targets: [ISSUE],
                inputs: {},
                place: "parent",
                step,
              })
              .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
          yield* registerAcme(
            acmeKind([onIssue("flow"), onIssue("step")], {
              flow: (scope) =>
                Effect.gen(function* () {
                  yield* scope.markOutside
                  const launched = yield* child(scope, "review#1")
                  const ended = yield* Stream.runLast(scope.children.follow(launched.id))
                  if (ended._tag === "Some") children.push(ended.value)
                }),
              // Seen while its tree runs: a step's session closes once its tree is over.
              step: (scope) =>
                Effect.gen(function* () {
                  const session = yield* scope.openSession({})
                  opened.push((yield* sessions.get(session.id)).grant.behind)
                }).pipe(Effect.orDie),
            }),
          )
          const launcher = yield* Launcher
          const parent = yield* launcher.launchByTrigger("acme", {
            trigger: "t",
            subject: { kind: "acme", name: "flow" },
            targets: [ISSUE],
          })
          const done = yield* runEnded(parent.id)
          assert.strictEqual(done.status, "succeeded")
          const [step] = children
          if (step === undefined) throw new Error("no step")
          assert.deepStrictEqual(
            [step.status, step.parent, step.launchedBy, step.readOutside],
            ["succeeded", parent.id, { _tag: "Run", run: parent.id, step: "review#1" }, true],
          )
          // Its parent's grant, one launch less deep, with no gesture of mine.
          assert.deepStrictEqual(step.grant, { ...parent.grant, depth: 15, gesture: false })
          assert.deepStrictEqual(step.placement, done.placement)
          // Nobody is behind its session, as its tree, and what happens in it is its root's.
          assert.deepStrictEqual(opened, ["nobody"])
          assert.deepStrictEqual(yield* (yield* RunStore).scopeOf(step.id), {
            run: step.id,
            root: parent.id,
          })
          const told = yield* eventually(
            Effect.map((yield* Events).view({ root: parent.id }), ({ events }) =>
              events.filter((event) => event.scope?.run === parent.id).map((event) => event.name),
            ),
            (names) => names.includes("core.run.returned"),
          )
          assert.includeMembers(told, ["core.run.childLaunched", "core.run.returned"])

          // A numbered step goes on counting from the run's children.
          const numbered = yield* launcher.launchNumbered(parent.id, "review", {
            subject: { kind: "acme", name: "step" },
            targets: [ISSUE],
            inputs: {},
            place: "parent",
          })
          assert.deepStrictEqual(numbered.launchedBy, {
            _tag: "Run",
            run: parent.id,
            step: "review#2",
          })
          // A run is the child of its parent alone.
          const stranger = yield* Effect.flip(
            launcher.launchChild("run-nobody", {
              subject: { kind: "acme", name: "step" },
              targets: [ISSUE],
              inputs: {},
              place: "parent",
              step: "x",
            }),
          )
          assert.strictEqual(keyOf(stranger.message), "core.run.unknown")
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )

  it.live("are given back by their step when it is launched once, never doubled", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const seenIds: Array<string> = []
        const launching = (scope: RunScope, step: string, once: boolean) =>
          scope.children
            .launch({
              subject: { kind: "acme", name: "step" },
              targets: [ISSUE],
              inputs: {},
              place: "parent",
              step,
              ...(once ? { once } : {}),
            })
            .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
        yield* registerAcme(
          acmeKind([onIssue("flow"), onIssue("step")], {
            flow: (scope) =>
              Effect.gen(function* () {
                const again = yield* launching(scope, "a#1", true)
                // Replayed, as a body is after a restart: the same child, ended or not.
                yield* Stream.runDrain(scope.children.follow(again.id))
                const same = yield* launching(scope, "a#1", true)
                // Two at once make one; another step is another child.
                const [x, y] = yield* Effect.all(
                  [launching(scope, "b#1", true), launching(scope, "b#1", true)],
                  { concurrency: "unbounded" },
                )
                // Without `once`, a step already there is launched again, as it always was.
                const twice = yield* launching(scope, "a#1", false)
                seenIds.push(again.id, same.id, x.id, y.id, twice.id)
                yield* Stream.runDrain(scope.children.follow(twice.id))
              }),
          }),
        )
        const parent = yield* (yield* Launcher).launchByTrigger("acme", {
          trigger: "t",
          subject: { kind: "acme", name: "flow" },
          targets: [ISSUE],
        })
        assert.strictEqual((yield* runEnded(parent.id)).status, "succeeded")
        const [again, same, x, y, twice] = seenIds
        assert.strictEqual(same, again)
        assert.strictEqual(y, x)
        assert.notStrictEqual(x, again)
        assert.notStrictEqual(twice, again)
        const children = yield* first((yield* Runs).changes({ parent: parent.id, limit: 10 }))
        assert.sameMembers(
          children.map((one) => one.id),
          [again ?? "", x ?? "", twice ?? ""],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("never run in what a plugin keeps", () =>
    withHome((home) => {
      const kept = join(home, "data", "acme")
      mkdirSync(kept, { recursive: true })
      const workspaces = [workspaceAt("kept", kept)]
      return Effect.gen(function* () {
        const launcher = yield* Launcher
        const on = [{ kind: "workspace", id: "kept" }]
        // A folder I registered myself, whatever it is: my own launch runs there.
        const parent = yield* launcher.launch(yield* requestFor(NEW_SESSION, on, workspaces), ME)
        yield* runWhen(parent.id, (it) => it.status === "succeeded")
        const refused = yield* Effect.flip(
          launcher.launchChild(parent.id, {
            subject: NEW_SESSION,
            targets: [],
            inputs: {},
            place: "parent",
            step: "x",
          }),
        )
        assert.strictEqual(keyOf(refused.message), "core.launch.childInData")
        assert.lengthOf(yield* first((yield* Runs).changes({ parent: parent.id, limit: 5 })), 0)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("put their wait for me on their parent, which is the one line", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        const go = yield* Deferred.make<void>()
        yield* registerAcme(
          acmeKind([onIssue("flow"), onIssue("form")], {
            flow: (scope) =>
              Effect.gen(function* () {
                const launched = yield* scope.children
                  .launch({
                    subject: { kind: "acme", name: "form" },
                    targets: [ISSUE],
                    inputs: {},
                    place: "parent",
                    step: "form#1",
                  })
                  .pipe(Effect.orDie)
                yield* Stream.runDrain(scope.children.follow(launched.id))
              }),
            form: (scope) =>
              Effect.gen(function* () {
                yield* scope.wait({ id: "form", reason: literal("Fill it"), forMe: true })
                yield* Deferred.await(go)
                yield* scope.unwait("form")
              }),
          }),
        )
        const request = yield* requestFor({ kind: "acme", name: "flow" }, [ISSUE], workspaces)
        const parent = yield* (yield* Launcher).launch(request, ME)
        const waiting = yield* runWhen(parent.id, (it) => it.status === "waiting")
        assert.isTrue(waiting.waitingForMe)
        const [wait] = waiting.waits
        if (wait?._tag !== "Child") throw new Error("no child wait")
        const child = yield* (yield* Runs).get(wait.run)
        assert.deepStrictEqual([child.status, child.waitingForMe], ["waiting", false])
        // One notice, the parent's: the child says nothing of its own.
        yield* eventually(
          Effect.sync(() => kept.notices.length),
          (count) => count > 0,
        )
        assert.deepStrictEqual(
          kept.notices.map((notice) => [notice.kind, notice.key]),
          [["run.waiting", `run:${parent.id}`]],
        )
        yield* Deferred.succeed(go, undefined)
        const done = yield* runEnded(parent.id)
        assert.deepStrictEqual([done.status, done.waits], ["succeeded", []])
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )
})

describe("the waits of a run", () => {
  it.live("on my reply in a session end when I write to it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const go = yield* Deferred.make<void>()
        yield* registerAcme(
          acmeKind([onIssue("ask")], {
            ask: (scope) =>
              Effect.gen(function* () {
                const session = yield* Effect.orDie(scope.openSession({}))
                yield* scope.waitForReply(session.id, literal("Tell me which one"))
                yield* Deferred.await(go)
              }),
          }),
        )
        const request = yield* requestFor({ kind: "acme", name: "ask" }, [ISSUE], workspaces)
        const run = yield* (yield* Launcher).launch(request, ME)
        const waiting = yield* runWhen(run.id, (it) => it.status === "waiting")
        const session = waiting.sessions[0] ?? ""
        assert.isTrue(waiting.waitingForMe)
        assert.deepStrictEqual(
          waiting.waits.map((wait) => [wait._tag, wait.id]),
          [["Reply", `reply:${session}`]],
        )
        const sessions = yield* HeldSessions
        yield* sessions.send(session, "The first one")
        const back = yield* runWhen(run.id, (it) => it.waits.every((wait) => wait._tag !== "Reply"))
        assert.notStrictEqual(back.status, "failed")
        yield* Deferred.succeed(go, undefined)
        assert.strictEqual((yield* runEnded(run.id)).status, "succeeded")
        // The run does not wait for the turn my reply started: that turn keeps its transcript in
        // the home, and the home goes when the test ends, so the turn is let end first.
        yield* first(sessions.watch(session), ({ event }) => event._tag === "TurnFinished").pipe(
          Effect.timeout("10 seconds"),
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

describe("stopping, pausing and abandoning a run", () => {
  /** A kind whose runs wait on the world until `go`, and say how they were entered. */
  const patient = (
    entered: Array<string>,
    go: Deferred.Deferred<void>,
    more: Partial<ActionKind> = {},
  ) =>
    acmeKind(
      [onIssue("wait")],
      {
        wait: (scope) =>
          Effect.gen(function* () {
            entered.push("start")
            yield* scope.wait({ id: "world", reason: literal("Later"), forMe: false })
            yield* Deferred.await(go)
          }),
      },
      more,
    )

  it.live("a pause interrupts it without telling me, and its kind resumes it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const kept = seen()
      return Effect.gen(function* () {
        const entered: Array<string> = []
        const go = yield* Deferred.make<void>()
        yield* registerAcme(
          patient(entered, go, { resume: () => Effect.sync(() => void entered.push("resume")) }),
        )
        const launcher = yield* Launcher
        const request = yield* requestFor({ kind: "acme", name: "wait" }, [ISSUE], workspaces)
        const run = yield* launcher.launch(request, ME)
        const waiting = yield* runWhen(run.id, (it) => it.status === "waiting")
        // It waits on the world, not on me.
        assert.isFalse(waiting.waitingForMe)
        yield* launcher.pause(run.id)
        const paused = yield* (yield* Runs).get(run.id)
        assert.deepStrictEqual(
          [paused.status, paused.paused, paused.waitingForMe, keyOf(paused.error), paused.waits],
          ["interrupted", true, false, "core.run.paused", []],
        )
        assert.deepStrictEqual(kept.notices, [])
        assert.strictEqual(
          keyOf(yield* Effect.flip(launcher.pause(run.id))),
          "core.run.notPausable",
        )

        const resumed = yield* launcher.resume(run.id)
        assert.strictEqual(resumed.status, "running")
        const done = yield* runEnded(run.id)
        assert.deepStrictEqual([done.status, done.paused, done.error], ["succeeded", false, null])
        assert.deepStrictEqual(entered, ["start", "resume"])
        assert.strictEqual(
          keyOf(yield* Effect.flip(launcher.resume(run.id))),
          "core.run.notResumable",
        )
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("a stop is final; with a path of its kind's own, it is an abandon", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const entered: Array<string> = []
        const go = yield* Deferred.make<void>()
        const launcher = yield* Launcher
        const runs = yield* Runs
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("acme", issueKind)
        const request = (subject: { kind: string; name: string }) =>
          requestFor(subject, [ISSUE], workspaces)

        // No path of its own: stopped at once.
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* catalog.registerActionKind("acme", patient(entered, go))
            const run = yield* launcher.launch(yield* request({ kind: "acme", name: "wait" }), ME)
            yield* runWhen(run.id, (it) => it.status === "waiting")
            yield* launcher.stop(run.id)
            const stopped = yield* runs.get(run.id)
            assert.deepStrictEqual(
              [stopped.status, keyOf(stopped.error), stopped.waits],
              ["cancelled", "core.run.stopped", []],
            )
            assert.strictEqual(keyOf(yield* Effect.flip(launcher.stop(run.id))), "core.run.ended")
            assert.strictEqual(
              keyOf(yield* Effect.flip(launcher.abandon(run.id))),
              "core.run.notAbandonable",
            )
          }),
        )

        // With one: its path runs while the run is abandoning, then it ends cancelled.
        const leave = yield* Deferred.make<void>()
        yield* catalog.registerActionKind(
          "acme",
          patient(entered, go, {
            cancel: (scope) =>
              Effect.gen(function* () {
                entered.push(`cancel:${scope.run.abandoning}`)
                // The first one leaves when told; the next never does.
                yield* entered.filter((it) => it.startsWith("cancel:")).length === 1
                  ? Deferred.await(leave)
                  : Effect.never
              }),
          }),
        )
        const run = yield* launcher.launch(yield* request({ kind: "acme", name: "wait" }), ME)
        yield* runWhen(run.id, (it) => it.status === "waiting")
        yield* launcher.stop(run.id)
        const abandoning = yield* runWhen(run.id, (it) => it.abandoning)
        assert.deepStrictEqual([abandoning.status, abandoning.waits], ["running", []])
        yield* Deferred.succeed(leave, undefined)
        const ended = yield* runWhen(run.id, (it) => it.status === "cancelled")
        assert.deepStrictEqual(
          [ended.abandoning, keyOf(ended.error)],
          [false, "core.run.abandoned"],
        )
        assert.include(entered, "cancel:true")

        // A second stop during the path ends it at once.
        const other = yield* launcher.launch(yield* request({ kind: "acme", name: "wait" }), ME)
        yield* runWhen(other.id, (it) => it.status === "waiting")
        yield* launcher.abandon(other.id)
        yield* runWhen(other.id, (it) => it.abandoning)
        yield* launcher.stop(other.id)
        const cut = yield* runs.get(other.id)
        assert.deepStrictEqual(
          [cut.status, cut.abandoning, keyOf(cut.error)],
          ["cancelled", false, "core.run.stopped"],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})

describe("what a restart cut", () => {
  it.live("is interrupted, with why, and starts again when I resume it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        // A run cut while it prepared its place.
        const cut = yield* Effect.gen(function* () {
          const run = yield* (yield* Launcher).launch(
            yield* requestFor(NEW_SESSION, API, workspaces),
            ME,
          )
          yield* runWhen(run.id, (it) => it.status === "preparing")
          // Written just after it changed: a restart finds what the file says.
          return yield* onDisk(home, run.id, (it) => it.status === "preparing")
        }).pipe(Effect.provide(runsApp(home, workspaces, "never")), Effect.scoped)

        const kept = seen()
        yield* Effect.gen(function* () {
          const found = yield* (yield* Runs).get(cut.id)
          assert.deepStrictEqual(
            [found.status, keyOf(found.error), found.waitingForMe, found.startedAt],
            ["interrupted", "core.run.interruptedByRestart", true, null],
          )
          assert.deepStrictEqual(
            kept.notices.map((notice) => notice.kind),
            ["run.interrupted"],
          )
          // Out of what waits for me without resuming it, then resumed all the same.
          const client = yield* Runs
          yield* client.dismiss(cut.id)
          assert.isFalse((yield* client.get(cut.id)).waitingForMe)
          yield* (yield* Launcher).resume(cut.id)
          const done = yield* runEnded(cut.id)
          assert.deepStrictEqual([done.status, done.error], ["succeeded", null])
          assert.lengthOf(done.sessions, 1)
        }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
      })
    }),
  )

  it.live("starts again with nobody behind it when a plugin resumes it, though I launched it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      const behind: Array<RunBehind> = []
      const kind = acmeKind([onIssue("note")], {
        note: (scope) => Effect.sync(() => void behind.push(scope.behind)),
      })
      return Effect.gen(function* () {
        const launchCut = Effect.gen(function* () {
          yield* registerAcme(kind)
          const request = yield* requestFor({ kind: "acme", name: "note" }, [ISSUE], workspaces)
          const run = yield* (yield* Launcher).launch(request, ME)
          yield* runWhen(run.id, (it) => it.status === "preparing")
          return yield* onDisk(home, run.id, (it) => it.status === "preparing")
        }).pipe(Effect.provide(runsApp(home, workspaces, "never")), Effect.scoped)
        const byPlugin = yield* launchCut
        const byMe = yield* launchCut
        const kept = seen()

        yield* Effect.gen(function* () {
          yield* registerAcme(kind)
          const launcher = yield* Launcher
          yield* launcher.resume(byPlugin.id, { byPlugin: true })
          yield* runWhen(byPlugin.id, (it) => it.status === "succeeded")
          yield* launcher.resume(byMe.id)
          yield* runWhen(byMe.id, (it) => it.status === "succeeded")
          // My launch was before the restart: what the plugin starts again is not my gesture.
          assert.deepStrictEqual(behind, ["nobody", "me"])
          // So is its worktree's preparation: no secret of mine, no setup of mine.
          assert.deepStrictEqual(kept.placedBehind, ["nobody", "me"])
        }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
      })
    }),
  )

  it.live("is followed again when it waited and its kind can, once its plugin is back", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const definitions = [onIssue("wait")]
        const waiting = yield* Effect.gen(function* () {
          yield* registerAcme(
            acmeKind(definitions, {
              wait: (scope) =>
                Effect.andThen(
                  scope.wait({ id: "world", reason: literal("Later"), forMe: false }),
                  Effect.never,
                ),
            }),
          )
          const request = yield* requestFor({ kind: "acme", name: "wait" }, [ISSUE], workspaces)
          const run = yield* (yield* Launcher).launch(request, ME)
          yield* runWhen(run.id, (it) => it.status === "waiting")
          return yield* onDisk(home, run.id, (it) => it.status === "waiting")
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)

        yield* Effect.gen(function* () {
          // Still waiting: its kind's plugin loads after the core.
          const store = yield* RunStore
          assert.strictEqual(
            (yield* SubscriptionRef.get(store.runs)).get(waiting.id)?.status,
            "waiting",
          )
          const followed: Array<string> = []
          yield* registerAcme(
            acmeKind(
              definitions,
              {},
              {
                reattach: (scope) =>
                  Effect.gen(function* () {
                    followed.push(scope.run.id)
                    yield* scope.unwait("world")
                  }),
              },
            ),
          )
          const done = yield* runEnded(waiting.id)
          assert.deepStrictEqual([done.status, done.waits], ["succeeded", []])
          assert.deepStrictEqual(followed, [waiting.id])
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )
})
