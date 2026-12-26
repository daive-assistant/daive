import {
  OfferSight,
  type OfferStanding,
  offerSeenOf,
  offerStandingOf,
  Refused,
  type SessionListen,
  SessionsMessages,
  type Subject,
  subjectKey,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, PubSub, Schema, Stream } from "effect"
import { Home } from "../../platform/index.ts"
import { SessionSubagents } from "../ports/SessionSubagents.ts"

export const OFFER_APPROVALS_FILE_NAME = "offer-approvals.json"
export const OFFER_APPROVALS_FILE_VERSION = 1

/**
 * `offer-approvals.json` v1: my yeses to the offers of a subscription starting alone, each with
 * what I saw (`OfferSight`). On this machine, never in a file of the project: a file anyone may
 * write never says that an offer starts alone. Losing it makes each offer ask me again.
 */
export const OfferApprovalsFile = Schema.Struct({
  version: Schema.Literal(OFFER_APPROVALS_FILE_VERSION),
  allowed: Schema.Array(
    Schema.Struct({
      /** The action that listens, as `subjectKey` writes it. */
      listener: Schema.String,
      /** The listen's id (`SessionListen.id`). */
      id: Schema.String,
      saw: OfferSight,
      at: Schema.Number,
    }),
  ),
})
export type OfferApprovalsFile = typeof OfferApprovalsFile.Type

const EMPTY: OfferApprovalsFile = { version: OFFER_APPROVALS_FILE_VERSION, allowed: [] }

/** How `offer-approvals.json` is opened through `Home.file`. */
export const OFFER_APPROVALS_FILE_SPEC = {
  schema: OfferApprovalsFile,
  version: OFFER_APPROVALS_FILE_VERSION,
  empty: EMPTY,
  mode: 0o600,
} as const

/** Where the offer of one listen stands now, and what I would allow. */
export interface OfferView {
  readonly id: string
  readonly standing: OfferStanding
  readonly sight: OfferSight | null
}

/**
 * Whether an offer of a subscription starts alone: my yes, kept by the core with the fingerprint
 * of what I saw (`OfferSight`: the subscription whole and the digest of the agent it offers), and
 * judged again on what there is now (`offerStandingOf`): changed, it asks me again; undone, my yes
 * holds again. Nothing but my yes (`AllowOfferAlone`, sent by `OfferAloneSwitch` alone) sets it.
 */
export class OfferApprovals extends Context.Service<
  OfferApprovals,
  {
    /** Where the offer of `listen` by `listener` stands now. */
    readonly standing: (listener: Subject, listen: SessionListen) => Effect.Effect<OfferView>
    /**
     * My yes to it starting alone, on what I saw (`seen`). Refused `core.sessions.offerUnknown`
     * when the agent it offers is not known, `core.sessions.offerChanged` when what it starts is
     * no longer what I saw.
     */
    readonly allow: (
      listener: Subject,
      listen: SessionListen,
      seen: string,
    ) => Effect.Effect<void, Refused>
    /** It asks me first again: my yes is dropped. */
    readonly askFirst: (listener: Subject, id: string) => Effect.Effect<void>
    /** My yeses, as I gave them: what one starts may have changed since, and asks me then. */
    readonly list: Effect.Effect<OfferApprovalsFile["allowed"]>
    /** Each change of my yeses. */
    readonly changes: Stream.Stream<void>
  }
>()("@daive/core/server/sessions/OfferApprovals") {
  static readonly layer = Layer.effect(
    OfferApprovals,
    Effect.gen(function* () {
      const file = yield* (yield* Home).file(OFFER_APPROVALS_FILE_NAME, OFFER_APPROVALS_FILE_SPEC)
      const subagents = yield* SessionSubagents
      const changed = yield* PubSub.unbounded<void>()

      const sawOf = (listener: Subject, id: string) =>
        Effect.map(
          file.read,
          (all) =>
            all.allowed.find((one) => one.listener === subjectKey(listener) && one.id === id)
              ?.saw ?? null,
        )

      return OfferApprovals.of({
        standing: Effect.fn("sessions.OfferApprovals.standing")(function* (listener, listen) {
          const sight = yield* subagents.sightOf(listener, listen)
          const saw = yield* sawOf(listener, listen.id)
          return { id: listen.id, standing: offerStandingOf(saw, sight), sight }
        }),

        allow: Effect.fn("sessions.OfferApprovals.allow")(function* (listener, listen, seen) {
          const sight = yield* subagents.sightOf(listener, listen)
          if (sight === null) {
            return yield* new Refused({ message: SessionsMessages.text("offerUnknown") })
          }
          if (offerSeenOf(sight) !== seen) {
            return yield* new Refused({ message: SessionsMessages.text("offerChanged") })
          }
          const at = yield* Clock.currentTimeMillis
          const key = subjectKey(listener)
          yield* file.update((all) => ({
            ...all,
            allowed: [
              ...all.allowed.filter((one) => !(one.listener === key && one.id === listen.id)),
              { listener: key, id: listen.id, saw: sight, at },
            ],
          }))
          yield* PubSub.publish(changed, undefined)
        }),

        askFirst: Effect.fn("sessions.OfferApprovals.askFirst")(function* (listener, id) {
          const key = subjectKey(listener)
          const before = yield* file.read
          if (!before.allowed.some((one) => one.listener === key && one.id === id)) return
          yield* file.update((all) => ({
            ...all,
            allowed: all.allowed.filter((one) => !(one.listener === key && one.id === id)),
          }))
          yield* PubSub.publish(changed, undefined)
        }),

        list: Effect.map(file.read, (all) => all.allowed),
        changes: Stream.fromPubSub(changed),
      })
    }),
  )
}
