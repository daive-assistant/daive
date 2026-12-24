import { newDraftId } from "@daive/sdk/contracts"
import { PluginFiles } from "@daive/sdk/server"
import { Clock, Effect, Random, Semaphore, Stream, SubscriptionRef } from "effect"
import type { Suggestion } from "../../../shared/index.ts"
import { openedLate, SUGGESTIONS_FILE, SUGGESTIONS_SPEC } from "./files.ts"

/** The types and the relations the agent would like the ontology to have: I alone take one in. */
export interface Suggestions {
  readonly now: Effect.Effect<ReadonlyArray<Suggestion>>
  /** At once, then on every change. */
  readonly changes: Stream.Stream<ReadonlyArray<Suggestion>>
  /** Suggested again under the same name, the last one takes the place of the first. */
  readonly add: (suggestion: Omit<Suggestion, "id" | "at">) => Effect.Effect<void>
  readonly dismiss: (id: string) => Effect.Effect<void>
}

/** The most that wait for me: past it, the oldest goes. */
const AT_MOST = 30

const nameOf = ({ type, relation }: Pick<Suggestion, "type" | "relation">): string =>
  type?.name ?? relation?.name ?? ""

export const makeSuggestions: Effect.Effect<Suggestions, never, PluginFiles> = Effect.gen(
  function* () {
    const file = yield* openedLate(yield* PluginFiles, SUGGESTIONS_FILE, SUGGESTIONS_SPEC)
    const revision = yield* SubscriptionRef.make(0)
    const changing = yield* Semaphore.make(1)
    const now = Effect.map(file.read, ({ suggestions }) => suggestions)
    const change = (f: (all: ReadonlyArray<Suggestion>) => ReadonlyArray<Suggestion>) =>
      changing.withPermit(
        Effect.gen(function* () {
          yield* file.write({ version: 1, suggestions: f(yield* now) })
          yield* SubscriptionRef.update(revision, (count) => count + 1)
        }),
      )
    return {
      now,
      changes: Stream.mapEffect(SubscriptionRef.changes(revision), () => now),
      add: (suggestion) =>
        Effect.gen(function* () {
          const at = yield* Clock.currentTimeMillis
          const id = newDraftId(at, yield* Random.next)
          yield* change((all) =>
            [
              ...all.filter((one) => nameOf(one) !== nameOf(suggestion)),
              { ...suggestion, id, at },
            ].slice(-AT_MOST),
          )
        }),
      dismiss: (id) => change((all) => all.filter((one) => one.id !== id)),
    }
  },
)
