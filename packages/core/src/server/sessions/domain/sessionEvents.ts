import {
  type EventData,
  requestWaitOf,
  type Session,
  type SessionEvent,
  type Value,
} from "@daive/sdk/contracts"

/** An event of a session the core records (`core.session.*`). */
export interface SessionCoreEvent {
  readonly name: string
  readonly data: EventData
}

/** How many questions an AskUserQuestion asks, when it says. */
const questionsOf = (input: unknown): number | null => {
  const questions = (input as { readonly questions?: unknown } | null)?.questions
  return Array.isArray(questions) ? questions.length : null
}

const some = <A>(name: string, value: A | null | undefined): EventData =>
  value === null || value === undefined ? {} : { [name]: value as Value }

/**
 * The event of what a session's conversation gained, or `null` when it is not one: a message
 * sent to Claude, a tool called and answered (`toolOf` names the tool a call's answer is for), a
 * request of Claude and its answer, the end of an answer. Claude's own words are not events.
 *
 * References and counts only, never a text: the events are on disk for 30 days, and Daive stores
 * no conversation. Who wants what was said reads it in the session.
 */
export const sessionEventOf = (
  session: string,
  event: SessionEvent,
  toolOf: (toolUse: string) => string | undefined,
): SessionCoreEvent | null => {
  const of = (name: string, data: EventData): SessionCoreEvent => ({
    name: `core.session.${name}`,
    data: { session, ...data },
  })
  switch (event._tag) {
    case "UserMessage":
      return of("prompted", { length: event.text.length })
    case "ToolUse":
      return of("toolUsed", { toolUse: event.id, tool: event.tool })
    case "ToolResult":
      return of("toolAnswered", {
        toolUse: event.id,
        ...some("tool", toolOf(event.id)),
        isError: event.isError,
      })
    case "PermissionAsked": {
      const { request } = event
      const wait = requestWaitOf(request)
      if (wait._tag === "question") {
        return of("askUserQuestion", {
          request: request.id,
          ...some("questions", questionsOf(request.input)),
        })
      }
      if (wait._tag === "plan") return of("planProposed", { request: request.id })
      return of("permissionAsked", { request: request.id, tool: request.tool })
    }
    case "PermissionAnswered":
      return of("permissionAnswered", { request: event.requestId, allowed: event.allowed })
    case "TurnFinished":
      return of("turnFinished", {
        ...some("failed", event.error === null ? null : true),
        ...some("costUsd", event.costUsd),
        ...some("durationMs", event.durationMs),
        ...some("stopped", event.stopped === true ? true : null),
        ...some("limit", event.limit),
      })
    default:
      return null
  }
}

/**
 * The events of a session becoming `after` from `before` (`undefined`: it was not there, or is no
 * longer): `started` when it appears, `closed` when it goes, and the statuses it enters that say
 * something: `waiting` (with how many requests), `failed`, `interrupted`.
 */
export const sessionStatusEventsOf = (
  before: Session | undefined,
  after: Session | undefined,
): ReadonlyArray<SessionCoreEvent> => {
  const id = after?.id ?? before?.id
  if (id === undefined) return []
  const of = (name: string, data: EventData = {}): SessionCoreEvent => ({
    name: `core.session.${name}`,
    data: { session: id, ...data },
  })
  if (after === undefined) return [of("closed")]
  const happened: Array<SessionCoreEvent> = []
  if (before === undefined) happened.push(of("started"))
  if (before?.status !== after.status) {
    if (after.status === "waiting") happened.push(of("waiting", { requests: after.pending.length }))
    else if (after.status === "failed") happened.push(of("failed"))
    else if (after.status === "interrupted") happened.push(of("interrupted"))
  }
  return happened
}
