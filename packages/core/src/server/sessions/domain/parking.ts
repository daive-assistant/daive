import { type PermissionDecision, PermissionRequest } from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * Durable waits: the one state machine of a request Claude Code
 * leaves to the person. Pure: `SessionsLive` keeps a `Wait` per request and feeds it events.
 *
 * - **Asked**: a turn waits on it, live. Answered, the decision goes to Claude Code at once.
 * - **Parked**: nobody answered before `parksAt`, or Daive stopped. Claude Code was told no (its turn
 *   stopped at that call), the request stays as a card, kept in `sessions.json`.
 * - **Answered** (a parked one): the decision is held while the session resumes; when Claude asks
 *   the same call again, it gets the decision without asking the person twice. A turn that ends
 *   without asking it again drops it.
 * - **Settling**: my answer acts on it (a launch card's `AnswerLaunch`), from the wait it was
 *   (`from`): nobody else may answer it, the clock and the end of the turn leave it, a restart parks
 *   it. It goes once the act succeeded, and is `from` again if it failed.
 */
export type Wait =
  | { readonly _tag: "Asked"; readonly request: PermissionRequest; readonly parksAt: number }
  | { readonly _tag: "Parked"; readonly request: PermissionRequest; readonly since: number }
  | {
      readonly _tag: "Answered"
      readonly request: PermissionRequest
      readonly decision: PermissionDecision
    }
  | { readonly _tag: "Settling"; readonly request: PermissionRequest; readonly from: Wait }

export type WaitEvent =
  /** The person decided. */
  | { readonly _tag: "Answer"; readonly decision: PermissionDecision }
  /** The clock: an asked request parks once `parksAt` is past. */
  | { readonly _tag: "Tick"; readonly now: number }
  /** The turn the request belongs to ended (stopped, failed, process closed). */
  | { readonly _tag: "TurnEnded" }
  /** Daive stops, or starts again on what the last one kept. */
  | { readonly _tag: "Restart"; readonly now: number }
  /** Claude Code asks `request` (a new call), which may be this wait's call again. */
  | { readonly _tag: "Asked"; readonly request: PermissionRequest; readonly now: number }

/**
 * How long an asked request waits for the person before it parks, unless Settings › Sessions says
 * otherwise (`Preferences.sessions.parkAfterMinutes`).
 */
export const PARK_AFTER_MS = 10 * 60_000

/**
 * The message that resumes a session once a parked request is answered, or after a restart:
 * Claude Code reads it, in English, and goes on where it stopped.
 */
export const RESUME_MESSAGE = "continue"

/** `value` as JSON whose objects have their keys sorted: two equal values give the same text. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).toSorted(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : inner,
  ) ?? "undefined"

/** Whether two requests are the same call: the same id, or the same tool with the same input. */
export const sameCall = (
  a: Pick<PermissionRequest, "id" | "tool" | "input">,
  b: Pick<PermissionRequest, "id" | "tool" | "input">,
): boolean => a.id === b.id || (a.tool === b.tool && canonical(a.input) === canonical(b.input))

/**
 * `request` as asked now: it parks at `now + after` (`PARK_AFTER_MS` unless said). Asked for the
 * first time now, unless it says when it was (`askedAt`).
 */
export const asked = (
  request: PermissionRequest,
  now: number,
  after: number = PARK_AFTER_MS,
): Wait => {
  const parksAt = now + after
  const { parkedAt: _parked, ...rest } = request
  return {
    _tag: "Asked",
    request: new PermissionRequest({ ...rest, askedAt: request.askedAt ?? now, parksAt }),
    parksAt,
  }
}

/** `request` parked since `since`. */
export const parkedAt = (request: PermissionRequest, since: number): Wait => {
  const { parksAt: _parks, ...rest } = request
  return { _tag: "Parked", request: new PermissionRequest({ ...rest, parkedAt: since }), since }
}

/** What `wait` becomes on `event`; `null` once it no longer waits for anyone. */
export const step = (wait: Wait, event: WaitEvent): Wait | null => {
  switch (wait._tag) {
    case "Asked":
      switch (event._tag) {
        case "Answer":
        case "TurnEnded":
          return null
        case "Tick":
          return event.now >= wait.parksAt ? parkedAt(wait.request, event.now) : wait
        case "Restart":
          return parkedAt(wait.request, event.now)
        case "Asked":
          return wait
      }
      break
    case "Parked":
      switch (event._tag) {
        case "Answer":
          return { _tag: "Answered", request: wait.request, decision: event.decision }
        case "Asked":
          // Claude asks the same call again (the session was resumed another way): live again,
          // the same card.
          return sameCall(wait.request, event.request)
            ? asked(new PermissionRequest({ ...event.request, id: wait.request.id }), event.now)
            : wait
        default:
          return wait
      }
    case "Answered":
      switch (event._tag) {
        case "Asked":
          // Given the held decision: it no longer waits.
          return sameCall(wait.request, event.request) ? null : wait
        case "TurnEnded":
          return null
        case "Restart":
          // The resumed turn was cut before Claude asked again: the person is asked again.
          return parkedAt(wait.request, event.now)
        default:
          return wait
      }
    case "Settling":
      // What my answer does goes to its end; only a restart cuts it, and the card stays.
      return event._tag === "Restart" ? parkedAt(wait.request, event.now) : wait
  }
}

/**
 * `wait` once my answer starts to act on it (`SessionRequests.settle`): `null` when it cannot be
 * answered (answered already, or another answer acts on it).
 */
export const settling = (wait: Wait): Wait | null =>
  wait._tag === "Asked" || wait._tag === "Parked"
    ? { _tag: "Settling", request: wait.request, from: wait }
    : null

/** The request a wait shows to the person, `null` when it shows none (an answered one). */
export const shownOf = (wait: Wait): PermissionRequest | null => {
  switch (wait._tag) {
    case "Answered":
      return null
    case "Settling":
      return new PermissionRequest({ ...wait.request, launching: true })
    default:
      return wait.request
  }
}

/** Whether a wait holds the decision for `request`, Claude asking its call again. */
export const decisionFor = (
  wait: Wait,
  request: PermissionRequest,
): PermissionDecision | undefined =>
  wait._tag === "Answered" && sameCall(wait.request, request) ? wait.decision : undefined

/** What `sessions.json` keeps of the waits: every request that still waits, as parked. */
export const keptOf = (waits: Iterable<Wait>, now: number): ReadonlyArray<PermissionRequest> =>
  [...waits].flatMap((wait) => {
    const back = step(wait, { _tag: "Restart", now })
    return back === null ? [] : [back.request]
  })

/** `value` with every string in it, at any depth, passed through `scrub`. */
const scrubbedDeep = (value: unknown, scrub: (text: string) => string): unknown => {
  if (typeof value === "string") return scrub(value)
  if (Array.isArray(value)) return value.map((item) => scrubbedDeep(item, scrub))
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, scrubbedDeep(item, scrub)]),
    )
  }
  return value
}

/**
 * A parked request as `sessions.json` keeps it: every text in it scrubbed (its input, a Bash
 * command that may quote a secret, its title, its preview). Only the card shows it after a restart:
 * Claude Code asks the call again, with its own input, when the session resumes.
 */
export const scrubbedRequest = (
  request: PermissionRequest,
  scrub: (text: string) => string,
): PermissionRequest =>
  Schema.decodeUnknownSync(PermissionRequest)(
    scrubbedDeep(Schema.encodeSync(PermissionRequest)(request), scrub),
  )
