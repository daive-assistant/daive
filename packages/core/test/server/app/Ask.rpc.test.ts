import {
  type ActionDef,
  type AskForm,
  type CatalogSnapshot,
  literal,
  NO_CHOICES,
  type OutputSpec,
  plan,
  type Run,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Two Daives one after the other, on a real repository.
vi.setConfig({ testTimeout: 60_000 })

/*
 * A run asks me (spec 09, step 2), over WebSocket on the real app: a kind of the test, `asker`,
 * asks with `scope.ask`; I answer through `AnswerWait`, before or after a restart on the same
 * home, from one tab or two; a question withdrawn goes; wrong values are refused.
 */

interface Restartable {
  readonly home: string
  readonly workspace: string
  readonly daive: ReturnType<typeof TestApp>
}

/** A home with the repository `api` added as a workspace by a first Daive that then stops. */
const withHome = <A, E, R>(test: (restartable: Restartable) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-ask-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    const daive = TestApp({ home })
    const workspace = yield* Effect.gen(function* () {
      const client = yield* coreClient
      return (yield* client.AddWorkspace({ path: "~/api" })).id
    }).pipe(Effect.provide(daive), Effect.scoped)
    return yield* test({ home, workspace, daive })
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const ANSWER: OutputSpec = {
  name: "answer",
  type: "string",
  label: literal("Answer"),
  description: "The answer.",
}

const definition = (name: string, outputs: ReadonlyArray<OutputSpec> = []): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs,
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

type Body = ActionKind["start"]

/** Registers the kind `asker`, its actions `definitions`, each run by its body in `bodies`. */
const registerAsker = (
  definitions: ReadonlyArray<ActionDef>,
  bodies: Readonly<Record<string, Body>>,
  more: Partial<Pick<ActionKind, "reattach">> = {},
) =>
  Effect.gen(function* () {
    yield* (yield* Catalog).registerActionKind("asker", {
      kind: "asker",
      label: literal("Asker"),
      definitions: Stream.concat(Stream.make(definitions), Stream.never),
      start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
      ...more,
    })
  })

/** Launches `stepper:<name>` on the workspace as the dialog would. */
const launch = (workspace: string, name: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "asker", name }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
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
    return (yield* client.Launch({ request: planned.request })).run.id
  })

const runWhen = (id: string, when: (run: Run) => boolean = () => true) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("15 seconds")),
  )

const ended = (run: Run) =>
  run.status === "succeeded" || run.status === "failed" || run.status === "interrupted"

const FORM: AskForm = {
  title: literal("Over budget: go on?"),
  show: { value: "Spent **$4** of $3.", trust: "own" },
  fields: [{ name: "budget", type: "number", label: literal("New budget") }],
  choices: [
    { name: "raise", label: literal("Raise it") },
    { name: "stop", label: literal("Stop") },
  ],
}

/** The run once its question `id` waits for me. */
const asking = (id: string, question: string) =>
  runWhen(id, (run) =>
    run.waits.some((wait) => wait._tag === "Ask" && wait.id === `ask:${question}`),
  )

/** Asks `go`, then says what it was answered (`answer`), counting what follows in `follows`. */
const asksGo =
  (follows: { count: number }): Body =>
  (scope) =>
    Effect.gen(function* () {
      const answer = yield* scope.ask({ id: "go", form: FORM })
      follows.count += 1
      yield* scope.output(
        "answer",
        answer === null ? "withdrawn" : `${answer.choice}:${String(answer.values.budget)}`,
      )
    }).pipe(Effect.orDie)

const answerOf = (run: string, wait: string, choice: string, values: Record<string, unknown>) =>
  Effect.flatMap(coreClient, (client) =>
    client.AnswerWait({ run, wait, answer: { _tag: "Ask", choice, values } }),
  )

describe("a run asks me", () => {
  it.live("I answer after a restart: what follows starts once; a second answer is told", () =>
    withHome(({ workspace, daive }) =>
      Effect.gen(function* () {
        const follows = { count: 0 }
        const id = yield* Effect.gen(function* () {
          yield* registerAsker([definition("ask", [ANSWER])], { ask: asksGo(follows) })
          const id = yield* launch(workspace, "ask")
          const waiting = yield* asking(id, "go")
          assert.strictEqual(waiting.status, "waiting")
          assert.isTrue(waiting.waitingForMe)
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)
        assert.strictEqual(follows.count, 0)

        yield* Effect.gen(function* () {
          yield* registerAsker([definition("ask", [ANSWER])], {}, { reattach: asksGo(follows) })
          // The question is kept across the restart, as it was.
          const kept = yield* asking(id, "go")
          const wait = kept.waits.find((it) => it._tag === "Ask")
          assert.deepStrictEqual(wait?._tag === "Ask" ? wait.form : null, FORM)
          assert.isTrue(kept.waitingForMe)

          // Wrong values are refused, with what is wrong.
          const wrong = yield* Effect.flip(answerOf(id, "ask:go", "raise", { budget: "ten" }))
          assert.strictEqual(keyOf(wrong), "core.run.ask.invalid")
          assert.deepStrictEqual(
            (wrong._tag === "Refused" ? (wrong.issues ?? []) : []).map((it) => [it.at, it.code]),
            [["budget", "core.value.notNumber"]],
          )
          const unknown = yield* Effect.flip(answerOf(id, "ask:go", "later", { budget: 5 }))
          assert.strictEqual(keyOf(unknown), "core.run.ask.invalid")
          // A yes is no answer to a question.
          const yes = yield* Effect.flip(
            Effect.flatMap(coreClient, (client) =>
              client.AnswerWait({
                run: id,
                wait: "ask:go",
                answer: { _tag: "Confirm", allow: true },
              }),
            ),
          )
          assert.strictEqual(keyOf(yes), "core.run.wrongAnswer")

          yield* answerOf(id, "ask:go", "raise", { budget: 5 })
          const done = yield* runWhen(id, ended)
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.outputs, { answer: "raise:5" })
          assert.deepStrictEqual(done.waits, [])
          assert.strictEqual(follows.count, 1)

          // The other tab, late.
          const late = yield* Effect.flip(answerOf(id, "ask:go", "stop", { budget: 1 }))
          assert.strictEqual(keyOf(late), "core.run.answeredAlready")
        }).pipe(Effect.provide(daive), Effect.scoped)
      }),
    ),
  )

  it.live(
    "an answer given while no body listens is kept, and given to the body once it asks again",
    () =>
      withHome(({ workspace, daive }) =>
        Effect.gen(function* () {
          const follows = { count: 0 }
          const id = yield* Effect.gen(function* () {
            yield* registerAsker([definition("ask", [ANSWER])], { ask: asksGo(follows) })
            const id = yield* launch(workspace, "ask")
            yield* asking(id, "go")
            return id
          }).pipe(Effect.provide(daive), Effect.scoped)

          yield* Effect.gen(function* () {
            // Its kind is not back yet: nobody listens.
            yield* asking(id, "go")
            yield* answerOf(id, "ask:go", "stop", { budget: 2 })
            // Two tabs: the second is told.
            const second = yield* Effect.flip(answerOf(id, "ask:go", "raise", { budget: 9 }))
            assert.strictEqual(keyOf(second), "core.run.answeredAlready")
            const answered = yield* runWhen(id, (run) =>
              run.waits.some((it) => it._tag === "Ask" && it.answer !== null),
            )
            // Answered, it no longer waits for me: for its body.
            assert.isFalse(answered.waitingForMe)

            yield* registerAsker([definition("ask", [ANSWER])], {}, { reattach: asksGo(follows) })
            const done = yield* runWhen(id, ended)
            assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
            assert.deepStrictEqual(done.outputs, { answer: "stop:2" })
            assert.strictEqual(follows.count, 1)
          }).pipe(Effect.provide(daive), Effect.scoped)
        }),
      ),
  )

  it.live("a question withdrawn first goes, and `ask` gives null", () =>
    withHome(({ workspace, daive }) =>
      Effect.gen(function* () {
        const withdraws: Body = (scope) =>
          Effect.gen(function* () {
            const answer = yield* scope.ask({
              id: "late",
              form: FORM,
              withdrawn: Effect.sleep("1 second"),
            })
            yield* scope.output("answer", answer === null ? "withdrawn" : answer.choice)
          }).pipe(Effect.orDie)
        yield* registerAsker([definition("late", [ANSWER])], { late: withdraws })
        const id = yield* launch(workspace, "late")
        yield* asking(id, "late")
        const done = yield* runWhen(id, ended)
        assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
        assert.deepStrictEqual(done.outputs, { answer: "withdrawn" })
        assert.deepStrictEqual(done.waits, [])
        const gone = yield* Effect.flip(answerOf(id, "ask:late", "raise", { budget: 1 }))
        assert.strictEqual(keyOf(gone), "core.run.noSuchWait")
      }).pipe(Effect.provide(daive), Effect.scoped),
    ),
  )
})
