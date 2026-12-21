import { Schema } from "effect"
import { type Launchable, Subject } from "../actions/Action.ts"
import { type DaiveEvent, type EventKind, EventName } from "../events/Event.ts"
import { eventMatches } from "../events/eventGrammar.ts"
import type { Behind } from "../launch/Grant.ts"
import { fingerprint } from "../values/fingerprint.ts"
import type { LabelledRef, Value } from "../values/Value.ts"
import type { Session } from "./Session.ts"

/**
 * What a session listens to while it is active: the subscriptions of the agent it runs, copied
 * when it opens. An event about one of its targets becomes a letter for Claude (`EventLetter.ts`),
 * which may offer another of my agents as a subagent. Whether an offer starts alone is mine, never
 * the file's: an approval the core keeps out of git, with what I saw (`OfferSight`). Pure.
 */

/** What a session listens to, as its spec carries it. */
export const SessionListen = Schema.Struct({
  /** `<on>><offer name or "">`: names it in letters, passes and approvals (`listenIdOf`). */
  id: Schema.String,
  on: EventName,
  /** A filter in the grammar of the kind (`eventGrammar`); `""`: every one passes. */
  where: Schema.String,
  /** The template as written in the file, `{{ target }}`, `{{ at }}`, `{{ <field> }}`: trust `own`. */
  say: Schema.String,
  /** The action Claude may run as a subagent for it; `null`: it offers none. */
  offer: Schema.NullOr(Subject),
})
export type SessionListen = typeof SessionListen.Type

/** The id of a listen on `on` that offers `offer` (its name), or none. */
export const listenIdOf = (on: string, offer: string | null): string => `${on}>${offer ?? ""}`

/** What I look at when I let an offer start alone: what the switch draws, and what my yes keeps. */
export const OfferSight = Schema.Struct({
  /** The action that listens. */
  listener: Subject,
  on: EventName,
  where: Schema.String,
  say: Schema.String,
  /** The action it offers. */
  offered: Subject,
  /** `Launchable.digest` of the offered action. */
  digest: Schema.String,
})
export type OfferSight = typeof OfferSight.Type

/**
 * Where an offer stands: `ask`, it asks me first; `alone`, it starts alone as I allowed; `changed`,
 * I allowed it but what I saw changed since; `unknown`, I allowed it but its action is gone.
 */
export const OfferStanding = Schema.Literals(["ask", "alone", "changed", "unknown"])
export type OfferStanding = typeof OfferStanding.Type

const sameSubject = (a: Subject, b: Subject): boolean => a.kind === b.kind && a.name === b.name

/**
 * What I see of the offer of `listen` by `listener`, with the offered action as the catalog has it
 * now. `null`: it offers nothing, or the action it offers is unknown.
 */
export const offerSightOf = (
  listener: Subject,
  listen: SessionListen,
  offered: Launchable | null,
): OfferSight | null => {
  if (listen.offer === null || offered === null) return null
  if (!sameSubject(listen.offer, offered.subject)) return null
  return {
    listener: { kind: listener.kind, name: listener.name },
    on: listen.on,
    where: listen.where,
    say: listen.say,
    offered: { kind: listen.offer.kind, name: listen.offer.name },
    digest: offered.digest,
  }
}

/** The fingerprint of `sight`: what `AllowOfferAlone` takes as `seen`. */
export const offerSeenOf = (sight: OfferSight): string => fingerprint(sight as unknown as Value)

/**
 * In the order of `standingOf` (01): no yes → `ask`; no sight now → `unknown`; what I saw is
 * what there is now → `alone`; else `changed`.
 */
export const offerStandingOf = (saw: OfferSight | null, now: OfferSight | null): OfferStanding => {
  if (saw === null) return "ask"
  if (now === null) return "unknown"
  return offerSeenOf(saw) === offerSeenOf(now) ? "alone" : "changed"
}

/**
 * The target `event` happened to, when it reaches a session listening with `listen`: its entity is
 * one of `targets`, it is not `byDaive`, it was not recorded from `session` itself, and
 * `eventMatches` (02) passes it. `null`: no letter.
 */
export const listenMatches = (
  listen: SessionListen,
  targets: ReadonlyArray<LabelledRef>,
  kind: EventKind,
  event: DaiveEvent,
  session: string,
): LabelledRef | null => {
  const entity = event.entity
  if (entity === undefined) return null
  if (event.scope?.byDaive === true) return null
  if (event.scope?.session === session) return null
  const target = targets.find((one) => one.kind === entity.kind && one.id === entity.id)
  if (target === undefined) return null
  const passes = eventMatches(
    kind,
    { name: listen.on, entity: { kind: entity.kind, id: entity.id }, where: listen.where },
    event,
  )
  return passes ? target : null
}

/** How long after its last activity a session still lets a letter open a turn of its own. */
export const LISTEN_ACTIVE_MS = 24 * 3_600_000

/** Turns Daive may open alone in a row before a letter waits for my next message. */
export const WAKES_IN_A_ROW = 24

/** What `deliveryOf` reads. */
export interface DeliveryInput {
  /** `Session.grant.behind` (01). */
  readonly behind: Behind
  readonly session: Pick<Session, "status" | "stoppedAt" | "updatedAt">
  /** Turns Daive opened alone since my last message (02). */
  readonly wakesInARow: number
  readonly asleep: boolean
  /** Whether the run that opened it ended; `null`: no run. */
  readonly runEnded: boolean | null
  /** A task of a Daive key has not ended (04). */
  readonly subagentWorking: boolean
  readonly now: number
}

/**
 * Whether a letter may open a turn of its own (`alone`), or goes before my next message (`next`).
 * Alone only when someone is behind the session, it neither failed nor was cut nor stopped by me,
 * Daive has not opened 24 turns alone in a row, it does not sleep, its run (if any) ended, no
 * subagent of Daive works in it, and it was active in the last 24 hours.
 */
export const deliveryOf = (input: DeliveryInput): "alone" | "next" => {
  const { session } = input
  const alone =
    input.behind !== "nobody" &&
    session.status !== "failed" &&
    session.status !== "interrupted" &&
    (session.stoppedAt === undefined || session.stoppedAt === null) &&
    input.wakesInARow < WAKES_IN_A_ROW &&
    !input.asleep &&
    input.runEnded !== false &&
    !input.subagentWorking &&
    input.now - session.updatedAt < LISTEN_ACTIVE_MS
  return alone ? "alone" : "next"
}
