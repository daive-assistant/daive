import { TargetMissing } from "@daive/sdk/contracts"
import { Catalog, operation, type Row, Store, targetKind } from "@daive/sdk/server"
import { Effect, Layer, Option } from "effect"
import { TallyMessages } from "../messages.ts"
import { Counter } from "./counter.ts"

const ID = "tally"

/** A tick as its target kind reads it: a row of the store. */
interface Tick {
  readonly id: number
  readonly parity: string
}

const tickOf = (row: Row): Tick => ({ id: Number(row.id), parity: String(row.data.parity) })

/** A tick named as a person writes it: `tick#<id>`. */
const TICK_REFERENCE = /^tick#(\d+)$/

/**
 * Tally's targets and operations: its ticks, a target kind "of the store" (the core publishes the
 * rows of its query), each with a field read on demand; an operation that reads a tick's parity at
 * the counter, and one that flips it there, a write, which the person is always asked about.
 */
export const TallyTargets = Layer.effectDiscard(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const store = yield* Store
    const counter = yield* Counter

    yield* catalog.registerTargetKind(
      targetKind<Tick>({
        kind: "tick",
        store: { query: { kind: "tick" }, entityOf: tickOf },
        label: TallyMessages.text("tickLabel"),
        plural: TallyMessages.text("tickPlural"),
        trust: "own",
        fields: {
          parity: {
            type: "string",
            label: TallyMessages.text("parityLabel"),
            description: "Whether the tick is odd or even.",
            trust: "own",
          },
          square: {
            type: "number",
            label: TallyMessages.text("squareLabel"),
            description: "The tick's number squared, read on demand.",
            trust: "own",
            read: (tick) => Effect.succeed(tick.id * tick.id),
          },
        },
        identify: (tick) => ({
          id: String(tick.id),
          label: `tick#${tick.id}`,
          title: `Tick ${tick.id}`,
          url: null,
          href: null,
          name: `tick-${tick.id}`,
        }),
        values: (tick) => ({ parity: tick.parity }),
        resolve: (id) =>
          store.get("tick", Number(id)).pipe(
            Effect.flatMap(
              Option.match({
                onNone: () =>
                  Effect.fail(
                    new TargetMissing({
                      ref: { kind: `${ID}.tick`, id },
                      message: TallyMessages.text("tickMissing"),
                    }),
                  ),
                onSome: (row) => Effect.succeed(tickOf(row)),
              }),
            ),
          ),
        parse: (text) => {
          const id = TICK_REFERENCE.exec(text.trim())?.[1]
          return Effect.succeed(id === undefined ? null : { kind: `${ID}.tick`, id })
        },
        workspaceFor: () => ({ _tag: "Nowhere", reason: TallyMessages.text("nowhere") }),
      }),
    )

    yield* catalog.registerOperation(
      operation<Tick>({
        id: "parity",
        kind: "tick",
        label: TallyMessages.text("parityOperation"),
        description: "Reads the parity of a tick at the counter.",
        inputs: [],
        outputs: [
          {
            name: "parity",
            type: "string",
            label: TallyMessages.text("parityLabel"),
            description: "odd or even",
          },
        ],
        effect: "read",
        trust: "own",
        run: (tick) => Effect.map(counter.parity(tick.id), (parity) => ({ parity })),
      }),
    )

    yield* catalog.registerOperation(
      operation<Tick>({
        id: "flip",
        kind: "tick",
        label: TallyMessages.text("flipOperation"),
        description: "Flips the parity of a tick at the counter.",
        inputs: [
          {
            name: "note",
            type: "string",
            label: TallyMessages.text("noteLabel"),
            required: false,
          },
        ],
        outputs: [
          {
            name: "parity",
            type: "string",
            label: TallyMessages.text("parityLabel"),
            description: "The parity it has now.",
          },
        ],
        effect: "write",
        trust: "own",
        run: (tick) =>
          counter.flip(tick.id, true).pipe(
            Effect.andThen(counter.parity(tick.id)),
            Effect.map((parity) => ({ parity })),
          ),
      }),
    )
  }),
)
