import { type LaunchRefused, literal, type OutputSpec, type Refused } from "@daive/sdk/contracts"
import { type ActionKind, type ChildLaunch, RunFailed, type RunScope } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Home } from "../../../src/server/platform/index.ts"
import { Launcher, type Runs } from "../../../src/server/runs/index.ts"
import {
  PLAYED_FILE_NAME,
  PLAYED_FILE_SPEC,
} from "../../../src/server/sessions/adapters/scripted/played.ts"
import { HeldSessions } from "../../../src/server/sessions/index.ts"
import { keyOf } from "../../helpers.ts"
import { requestFor, runEnded, runsApp, type Seen, seen, withHome, workspaceAt } from "./runsKit.ts"

/** A run that takes up the session of another, with a message (`ChildLaunch.continues`). */

const ME = { _tag: "Me" } as const
const API = [{ kind: "workspace", id: "api" }] as const
const TALK = { kind: "talk", name: "talk" } as const
const SAID: OutputSpec = {
  name: "said",
  type: "string",
  label: literal("Said"),
  description: "What it was told.",
}

const definition = (name: string, outputs: ReadonlyArray<OutputSpec>) => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs,
  bindings: [{ kind: "workspace" }],
  effects: "read" as const,
  issues: [],
})

/** Sends `message` in the run's session, waits for the end of its answer; `fail` fails after it. */
const talk = (scope: RunScope, message: string) =>
  Effect.gen(function* () {
    const session = yield* scope.openSession({ title: message, model: "opus", effort: "high" })
    const over = yield* Effect.forkChild(
      session.watch.pipe(
        Stream.dropUntil(
          ({ event }) => event._tag === "UserMessage" && event.text.includes(message),
        ),
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
        Stream.runDrain,
      ),
    )
    yield* session.send(message)
    yield* Fiber.join(over)
    yield* scope.output("said", message)
    if (message === "fail") yield* new RunFailed({ message: literal("It failed") })
  }).pipe(Effect.catchTag("Refused", ({ message }) => Effect.fail(new RunFailed({ message }))))

/** `talk:talk` sends a message in a session, which it can take up; `flow:flow` runs `body`. */
const register = (body: ActionKind["start"]) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const kindOf = (name: string, outputs: ReadonlyArray<OutputSpec> = []) => ({
      kind: name,
      label: literal(name),
      definitions: Stream.concat(Stream.make([definition(name, outputs)]), Stream.never),
    })
    yield* catalog.registerActionKind("acme", {
      ...kindOf("talk", [SAID]),
      start: (scope) => talk(scope, "hello"),
      resume: (scope) => talk(scope, "again"),
      continue: talk,
    })
    yield* catalog.registerActionKind("acme", { ...kindOf("flow"), start: body })
  })

const child = (step: string): ChildLaunch => ({
  subject: TALK,
  targets: [{ kind: "workspace", id: "api" }],
  inputs: {},
  place: "parent",
  step,
})

/** The child that sends `message` in the session of the run `run`. */
const next = (step: string, run: string, message: string): ChildLaunch => ({
  ...child(step),
  targets: [],
  continues: { run, message },
})

type Services = Runs | Launcher | HeldSessions | Home

/** What `body` gives, run as the body of `flow:flow`, whose children it launches. */
const inFlow = <A>(
  body: (scope: RunScope) => Effect.Effect<A, LaunchRefused | Refused, Services>,
  kept: Seen = seen(),
) =>
  withHome((home, folder) => {
    const workspaces = [workspaceAt("api", folder)]
    return Effect.gen(function* () {
      const done = yield* Deferred.make<A, LaunchRefused | Refused>()
      const services = yield* Effect.context<Services>()
      yield* register((scope) =>
        Effect.asVoid(Deferred.complete(done, body(scope).pipe(Effect.provideContext(services)))),
      )
      const request = yield* requestFor({ kind: "flow", name: "flow" }, API, workspaces)
      yield* (yield* Launcher).launch(request, ME)
      return yield* Deferred.await(done).pipe(Effect.timeout("20 seconds"))
    }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
  })

/** The child `launch`, once it ended. */
const spoken = (scope: RunScope, launch: ChildLaunch) =>
  Effect.flatMap(scope.children.launch(launch), (run) => Effect.orDie(runEnded(run.id)))

describe("a run that goes on in the session of another", () => {
  it.live("keeps the session, the folder and the targets", () =>
    Effect.gen(function* () {
      const all = yield* inFlow((scope) =>
        Effect.gen(function* () {
          const first = yield* spoken(scope, child("first"))
          const second = yield* spoken(scope, next("second", first.id, "and then?"))
          const third = yield* spoken(scope, next("third", first.id, "and after?"))
          return [first, second, third] as const
        }),
      )
      const [first, second, third] = all
      for (const one of all) {
        assert.strictEqual(one.status, "succeeded", JSON.stringify(one.error))
        assert.deepStrictEqual(one.sessions, first.sessions)
        assert.deepStrictEqual(one.targets, first.targets)
        assert.strictEqual(one.placement.path, first.placement.path)
      }
      assert.deepStrictEqual(second.outputs, { said: "and then?" })
      assert.deepStrictEqual(third.continues, {
        run: first.id,
        session: first.sessions[0],
        message: "and after?",
      })
    }),
  )

  it.live("refuses a run that is not over, of another action, or gone", () =>
    Effect.gen(function* () {
      const refusals = yield* inFlow((scope) =>
        Effect.gen(function* () {
          const first = yield* spoken(scope, child("first"))
          const refusedAs = (launch: ChildLaunch) =>
            Effect.map(Effect.orDie(Effect.flip(scope.children.launch(launch))), (one) =>
              keyOf(one.message),
            )
          const gone = yield* refusedAs(next("a", "nothing", "?"))
          const other = yield* refusedAs({
            ...next("b", first.id, "?"),
            subject: { kind: "flow", name: "flow" },
          })
          const working = yield* scope.children.launch(next("c", first.id, "one"))
          const busy = yield* refusedAs(next("d", first.id, "two"))
          const notOver = yield* refusedAs(next("e", working.id, "three"))
          yield* Effect.orDie(runEnded(working.id))
          return { gone, other, busy, notOver }
        }),
      )
      assert.deepStrictEqual(refusals, {
        gone: "core.launch.continueGone",
        other: "core.launch.continueNotMine",
        busy: "core.launch.continueBusy",
        notOver: "core.launch.continueNotOver",
      })
    }),
  )

  it.live("takes up what a rule's run opened only when I start that run again", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const launcher = yield* Launcher
        const services = yield* Effect.context<Services>()
        const opened: Array<string> = []
        const refusals: Array<string | null> = []
        yield* register((scope) =>
          Effect.gen(function* () {
            const [before] = opened
            const run = yield* spoken(
              scope,
              before === undefined ? child("first") : next("next", before, "and then?"),
            )
            opened.push(run.id)
          }).pipe(
            Effect.catchTag("LaunchRefused", (refused) =>
              Effect.sync(() => void refusals.push(keyOf(refused.message))),
            ),
            Effect.provideContext(services),
          ),
        )
        const subject = { kind: "flow", name: "flow" }
        const byRule = yield* launcher.launchByRule(
          {
            id: "r-1",
            name: "On the workspace",
            enabled: true,
            on: ["acme.issue.opened"],
            where: {},
            subject,
            inputs: {},
            owner: "core",
            since: 0,
            createdAt: 0,
            updatedAt: 0,
            allowed: { at: 0, saw: null },
          },
          { event: "ev-1", depth: 1, target: { kind: "workspace", id: "api" }, notTwice: true },
        )
        yield* runEnded(byRule.id)
        const request = yield* requestFor(subject, API, workspaces)
        // Launched apart, a run of mine has nothing to do with it.
        yield* runEnded((yield* launcher.launch(request, ME)).id)
        assert.deepStrictEqual(refusals, ["core.launch.continueNotMine"])
        const reuse = { run: byRule.id, adopt: {}, until: null, items: null }
        yield* runEnded((yield* launcher.launch({ ...request, reuse }, ME)).id)
        assert.strictEqual(refusals.length, 1)
        const [first, second] = yield* Effect.forEach(opened, (id) => runEnded(id))
        assert.strictEqual(second?.status, "succeeded", JSON.stringify(second?.error))
        assert.deepStrictEqual(second?.sessions, first?.sessions)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("a failed run whose session went on since cannot be resumed", () =>
    Effect.gen(function* () {
      const given = yield* inFlow((scope) =>
        Effect.gen(function* () {
          const first = yield* spoken(scope, child("first"))
          const failed = yield* spoken(scope, next("second", first.id, "fail"))
          const third = yield* spoken(scope, next("third", first.id, "and after?"))
          const refused = yield* Effect.orDie(Effect.flip((yield* Launcher).resume(failed.id)))
          return { ends: [failed.status, third.status], refused: keyOf(refused.message) }
        }),
      )
      assert.deepStrictEqual(given, {
        ends: ["failed", "succeeded"],
        refused: "core.run.sessionWentOn",
      })
    }),
  )

  it.live("fails while Claude works in it for me, sending nothing; goes on once closed", () => {
    const kept = seen()
    return Effect.gen(function* () {
      const { first, busy, owner, closed } = yield* inFlow(
        (scope) =>
          Effect.gen(function* () {
            const sessions = yield* HeldSessions
            const first = yield* spoken(scope, child("first"))
            const [id = ""] = first.sessions
            kept.claude.pace = 60_000
            yield* sessions.sendMine(id, "wait, look at this")
            const busy = yield* spoken(scope, next("busy", first.id, "and then?"))
            const owner = (yield* sessions.get(id)).run
            kept.claude.pace = null
            yield* sessions.interrupt(id)
            yield* sessions.changes.pipe(
              Stream.takeUntil((all) => all.some((one) => one.id === id && one.status === "idle")),
              Stream.runDrain,
            )
            yield* sessions.close(id, "keep")
            const closed = yield* spoken(scope, next("closed", first.id, "and now?"))
            return { first, busy, owner, closed }
          }),
        kept,
      )
      assert.strictEqual(busy.status, "failed")
      assert.strictEqual(keyOf(busy.error ?? undefined), "core.sessions.takeWhileWorking")
      assert.strictEqual(owner, first.id)
      assert.strictEqual(closed.status, "succeeded", JSON.stringify(closed.error))
      assert.deepStrictEqual(closed.sessions, first.sessions)
      // Claude Code is asked the same conversation, with the model and the effort it had.
      assert.deepInclude(kept.claude.opened.at(-1), {
        sessionId: first.sessions[0] ?? "",
        resume: true,
        model: "opus",
        effort: "high",
      })
    })
  })

  it.live("fails, saying so, when Claude Code no longer keeps the conversation", () =>
    Effect.gen(function* () {
      const gone = yield* inFlow((scope) =>
        Effect.gen(function* () {
          const first = yield* spoken(scope, child("first"))
          yield* (yield* HeldSessions).close(first.sessions[0] ?? "", "keep")
          const played = yield* Effect.orDie((yield* Home).file(PLAYED_FILE_NAME, PLAYED_FILE_SPEC))
          yield* played.update((content) => ({ ...content, sessions: [] }))
          return yield* spoken(scope, next("gone", first.id, "and then?"))
        }),
      )
      assert.strictEqual(gone.status, "failed")
      assert.strictEqual(keyOf(gone.error ?? undefined), "core.sessions.takeGone")
    }),
  )
})
