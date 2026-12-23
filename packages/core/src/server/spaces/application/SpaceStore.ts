import {
  Refused,
  SPACE_LIMITS,
  type Space,
  type SpaceAlone,
  type SpaceDraft,
  SpacesMessages,
  type Text,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, type Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import { problemsOf, tidied } from "../domain/draft.ts"
import {
  KEPT_RUNS,
  type KeptSpace,
  newSpace,
  SPACES_FILE_NAME,
  SPACES_FILE_SPEC,
  withStarted,
} from "../domain/spacesFile.ts"

const refused = (message: Text) => new Refused({ message })

const unknown = refused(SpacesMessages.text("refused.unknown"))

/** `draft` as it is kept, or why it is refused. */
const checked = (draft: SpaceDraft): Effect.Effect<SpaceDraft, Refused> => {
  const [problem] = problemsOf(draft)
  return problem === undefined ? Effect.succeed(tidied(draft)) : Effect.fail(refused(problem))
}

/**
 * My spaces, in `spaces.json` of the home: read whole when the server starts, written on each of my
 * gestures. What Buddy may start alone in one (`alone`, `alonePerDay`) changes by my gesture only
 * (`SpaceRpcs`): no session nor plugin reaches it.
 */
export class SpaceStore extends Context.Service<
  SpaceStore,
  {
    readonly list: Effect.Effect<ReadonlyArray<KeptSpace>>
    /** Every space, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<KeptSpace>>
    readonly get: (id: string) => Effect.Effect<KeptSpace, Refused>
    /** A new space, with what I let Buddy start alone in it as I made it. */
    readonly create: (
      draft: SpaceDraft,
      alone: ReadonlyArray<SpaceAlone>,
    ) => Effect.Effect<KeptSpace, Refused>
    /** What I wrote of the space `id`. */
    readonly save: (id: string, draft: SpaceDraft) => Effect.Effect<KeptSpace, Refused>
    readonly remove: (id: string) => Effect.Effect<void, Refused>
    readonly change: (
      id: string,
      patch: Partial<Pick<Space, "parked" | "buddy" | "awake" | "alone" | "alonePerDay">>,
    ) => Effect.Effect<void, Refused>
    /** `run` was launched from the space `id`. */
    readonly keepRun: (id: string, run: string) => Effect.Effect<void, Refused>
    /** Counts `count` runs Buddy starts alone now in `id`; `false`, and nothing counted, past its day. */
    readonly start: (id: string, count: number) => Effect.Effect<boolean>
  }
>()("@daive/core/server/spaces/SpaceStore") {
  static readonly layer = Layer.effect(
    SpaceStore,
    Effect.gen(function* () {
      const file = yield* (yield* Home).file(SPACES_FILE_NAME, SPACES_FILE_SPEC)
      const held = yield* SubscriptionRef.make((yield* file.read).spaces)

      /** Changes the spaces, in the file then in memory. One change at a time: the file's lock. */
      const write = (f: (spaces: ReadonlyArray<KeptSpace>) => ReadonlyArray<KeptSpace>) =>
        file
          .update((now) => ({ ...now, spaces: f(now.spaces) }))
          .pipe(
            Effect.andThen(file.read),
            Effect.flatMap(({ spaces }) => SubscriptionRef.set(held, spaces)),
          )

      const get = Effect.fn("spaces.SpaceStore.get")(function* (id: string) {
        const found = (yield* SubscriptionRef.get(held)).find((one) => one.id === id)
        return found === undefined ? yield* unknown : found
      })

      const replace = (id: string, f: (space: KeptSpace) => KeptSpace) =>
        Effect.andThen(
          get(id),
          write((spaces) => spaces.map((one) => (one.id === id ? f(one) : one))),
        )

      return SpaceStore.of({
        list: SubscriptionRef.get(held),
        changes: SubscriptionRef.changes(held),
        get,
        create: Effect.fn("spaces.SpaceStore.create")(function* (
          draft: SpaceDraft,
          alone: ReadonlyArray<SpaceAlone>,
        ) {
          const kept = yield* checked(draft)
          if ((yield* SubscriptionRef.get(held)).length >= SPACE_LIMITS.spaces) {
            return yield* refused(
              SpacesMessages.text("refused.tooMany", { max: SPACE_LIMITS.spaces }),
            )
          }
          const made = newSpace(crypto.randomUUID(), yield* Clock.currentTimeMillis, kept, alone)
          yield* write((spaces) => [...spaces, made])
          return made
        }),
        save: Effect.fn("spaces.SpaceStore.save")(function* (id: string, draft: SpaceDraft) {
          const kept = yield* checked(draft)
          yield* replace(id, (space) => ({ ...space, ...kept }))
          return yield* get(id)
        }),
        remove: Effect.fn("spaces.SpaceStore.remove")(function* (id: string) {
          yield* get(id)
          yield* write((spaces) => spaces.filter((one) => one.id !== id))
        }),
        change: Effect.fn("spaces.SpaceStore.change")((id, patch) =>
          replace(id, (space) => ({ ...space, ...patch })),
        ),
        keepRun: Effect.fn("spaces.SpaceStore.keepRun")((id: string, run: string) =>
          replace(id, (space) =>
            space.runs.includes(run)
              ? space
              : { ...space, runs: [...space.runs, run].slice(-KEPT_RUNS) },
          ),
        ),
        start: Effect.fn("spaces.SpaceStore.start")(function* (id: string, count: number) {
          const now = yield* Clock.currentTimeMillis
          let counted = false
          yield* write((spaces) =>
            spaces.map((one) => {
              const next = one.id === id ? withStarted(one, count, now) : null
              if (next !== null) counted = true
              return next ?? one
            }),
          )
          return counted
        }),
      })
    }),
  )
}
