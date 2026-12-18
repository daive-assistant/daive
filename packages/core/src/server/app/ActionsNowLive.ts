import { launchableIn, type Subject } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Stream } from "effect"
import { Catalog } from "../catalog/index.ts"
import { ActionsNow } from "../triggers/index.ts"

/**
 * The `ActionsNow` of the triggers, read from the catalog: the app wires it, as the triggers know
 * nothing of the catalog.
 */
export const ActionsNowLive = Layer.effect(
  ActionsNow,
  Effect.gen(function* () {
    const catalog = yield* Catalog
    return ActionsNow.of({
      get: Effect.fn("app.ActionsNow.get")(function* (subject: Subject) {
        const snapshot = yield* Stream.runHead(catalog.snapshot)
        return Option.match(snapshot, {
          onNone: () => null,
          onSome: (held) => launchableIn(held, subject),
        })
      }),
      changes: catalog.snapshot,
    })
  }),
)
