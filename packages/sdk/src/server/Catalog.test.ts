import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import {
  entityRefOf,
  isTextKey,
  literal,
  ME_GRANT,
  type RunSummary,
  TargetMissing,
  TargetsMessages,
} from "../contracts/index.ts"
import { type ActionKind, Catalog, operation, targetKind } from "./Catalog.ts"
import { OperationFailed } from "./OperationFailed.ts"
import { Rules } from "./Rules.ts"
import { OperationCancelled, RunFailed, RunInterrupted, type RunSessionSpec, Runs } from "./Runs.ts"
import type { OwnSession } from "./Sessions.ts"
import type { Row } from "./Store.ts"
import { type TriggerLaunch, Triggers } from "./Triggers.ts"

interface Ticket {
  readonly id: string
  readonly title: string
  readonly open: boolean
}

/** A kind whose targets are rows of its plugin's store, by local names only. */
const ticketKind = targetKind<Ticket>({
  kind: "ticket",
  store: {
    query: { kind: "ticket", where: { open: true } },
    entityOf: (row: Row) =>
      typeof row.data.title === "string"
        ? { id: String(row.id), title: row.data.title, open: row.data.open === true }
        : null,
  },
  label: literal("Ticket"),
  plural: literal("Tickets"),
  modelName: "ticket",
  trust: "team",
  fields: {
    open: { type: "boolean", label: literal("Open"), description: "Still open.", trust: "own" },
    body: {
      type: "markdown",
      label: literal("Body"),
      description: "Its text.",
      trust: "team",
      read: (ticket) => Effect.succeed(ticket.title),
    },
  },
  identify: (ticket) => ({
    id: ticket.id,
    label: `T-${ticket.id}`,
    title: ticket.title,
    url: null,
    href: null,
    name: `t-${ticket.id}`,
  }),
  values: (ticket) => ({ open: ticket.open }),
  resolve: (id) =>
    Effect.fail(
      new TargetMissing({
        ref: entityRefOf("desk", "ticket", id),
        message: TargetsMessages.text("field.title"),
      }),
    ),
  workspaceFor: () => ({ _tag: "Nowhere", reason: literal("No workspace holds tickets.") }),
})

describe("what a plugin registers in the catalog", () => {
  it("names a target kind and its store's rows by local names", () => {
    assert.strictEqual(ticketKind.kind, "ticket")
    assert.strictEqual(ticketKind.store?.query.kind, "ticket")
    const row: Row = { id: 7, data: { title: "x", open: true }, fetchedAt: 1 }
    assert.deepStrictEqual(ticketKind.store?.entityOf(row), { id: "7", title: "x", open: true })
    // A row that is no target is left out.
    assert.isNull(ticketKind.store?.entityOf({ ...row, data: {} }) ?? null)
    assert.strictEqual(ticketKind.identify({ id: "7", title: "x", open: true }).label, "T-7")
  })

  it.effect("names a missing target by its whole reference", () =>
    Effect.gen(function* () {
      const missing = yield* Effect.flip(ticketKind.resolve("7"))
      assert.strictEqual(missing._tag, "TargetMissing")
      assert.deepStrictEqual(missing._tag === "TargetMissing" ? missing.ref : null, {
        kind: "desk.ticket",
        id: "7",
      })
    }),
  )

  it.effect(
    "declares a write with the preview the person is asked on, and one that takes no target",
    () =>
      Effect.gen(function* () {
        const close = operation<Ticket>({
          id: "close",
          kind: "ticket",
          label: literal("Close"),
          description: "Closes the ticket.",
          inputs: [],
          outputs: [],
          effect: "write",
          trust: "own",
          confirm: {
            preview: (ticket) =>
              Effect.succeed({
                operation: "desk.close",
                label: literal("Close"),
                target: { ...entityRefOf("desk", "ticket", ticket.id), label: `T-${ticket.id}` },
                text: null,
                facts: [],
              }),
          },
          run: (ticket) =>
            ticket.open
              ? Effect.succeed({})
              : Effect.fail(
                  new OperationFailed({ message: literal("Already closed."), reason: "closed" }),
                ),
        })
        const ticket = { id: "7", title: "x", open: false }
        const failed = yield* Effect.flip(close.run(ticket, {}))
        assert.strictEqual(failed.reason, "closed")
        const preview = yield* close.confirm?.preview(ticket, {}) ?? Effect.succeed(null)
        assert.deepStrictEqual(preview?.target, { kind: "desk.ticket", id: "7", label: "T-7" })
        const create = operation<null>({
          id: "create",
          kind: "ticket",
          targetless: true,
          label: literal("Create"),
          description: "Creates a ticket.",
          inputs: [],
          outputs: [],
          effect: "write",
          trust: "own",
          run: (nothing) => Effect.succeed({ made: nothing === null }),
        })
        assert.deepStrictEqual(yield* create.run(null, {}), { made: true })
        assert.isUndefined(create.confirm)
      }),
  )

  it("lets an action kind open sessions without the fields the core sets itself", () => {
    const spec: RunSessionSpec = { permissionMode: "auto", instructions: "Review it." }
    const kind: ActionKind = {
      kind: "review",
      label: literal("Review"),
      definitions: undefined as never,
      start: (scope) =>
        Effect.gen(function* () {
          const session: OwnSession = yield* scope
            .openSession(spec)
            .pipe(Effect.mapError((refused) => new RunFailed({ message: refused.message })))
          yield* scope.waitForReply(session.id, literal("Waiting for my answer."))
        }),
    }
    assert.strictEqual(kind.kind, "review")
    // @ts-expect-error the core alone says what a run's sessions may do: the run's grant
    const grant: RunSessionSpec = { grant: ME_GRANT }
    // @ts-expect-error the core alone marks a run's sessions as having read outside text
    const readOutside: RunSessionSpec = { readOutside: false }
    // @ts-expect-error the folder is the run's placement
    const cwd: RunSessionSpec = { cwd: "/tmp" }
    assert.isDefined([grant, readOutside, cwd])
  })
})

describe("the facets of the catalog, the runs and the automations", () => {
  it("are services of the SDK, each under a key of its own", () => {
    const keys = [Catalog.key, Runs.key, Triggers.key, Rules.key]
    assert.deepStrictEqual(keys, [
      "@daive/sdk/server/Catalog",
      "@daive/sdk/server/Runs",
      "@daive/sdk/server/Triggers",
      "@daive/sdk/server/Rules",
    ])
  })

  it("end a run by errors that carry a text, never a sentence", () => {
    const message = TargetsMessages.text("field.title")
    const errors = [
      new RunFailed({ message }),
      new RunInterrupted({ message }),
      new OperationCancelled({ message }),
    ]
    assert.deepStrictEqual(
      errors.map((error) => error._tag),
      ["RunFailed", "RunInterrupted", "OperationCancelled"],
    )
    for (const error of errors) assert.isTrue(isTextKey(error.message))
    assert.isTrue(Schema.is(RunFailed)(errors[0]))
  })

  it("launches alone by an action and its targets, with nothing that says who approved", () => {
    const launch: TriggerLaunch = {
      trigger: "nightly",
      subject: { kind: "review", name: "tickets" },
      targets: [entityRefOf("desk", "ticket", 7)],
    }
    assert.deepStrictEqual(Object.keys(launch).sort(), ["subject", "targets", "trigger"])
    const summary = null as RunSummary | null
    assert.isNull(summary)
  })
})
