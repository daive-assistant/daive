import {
  type DaiveEvent,
  type EntityRef,
  EVENT_LIMITS,
  type EventKind,
  eventGrammar,
  eventInputsOf,
  eventLetterOf,
  eventMatches,
  type LabelledRef,
  type LetterOffer,
  LISTEN_ACTIVE_MS,
  listenMatches,
  parseFilter,
  type RunSummary,
  renderTemplate,
  type SessionListen,
} from "@daive/sdk/contracts"
import type { Subscription } from "../../shared/document.ts"
import { listenOf } from "../../shared/issues.ts"
import type { Rehearsal } from "../../shared/rpcs.ts"

/** How far back a rehearsal reads: the days the journal keeps. */
export const REHEARSAL_WINDOW_MS = EVENT_LIMITS.keptDays * 86_400_000

/** The occurrences a rehearsal shows, the newest first. */
export const REHEARSAL_HITS = 5

/** What `rehearse` replays. */
export interface RehearsalInput {
  /** The runs of the agent, as `Runs.list` gives them. */
  readonly runs: ReadonlyArray<RunSummary>
  /** The events named as the subscription's `on`, as `Events.view` gives them (newest first). */
  readonly events: ReadonlyArray<DaiveEvent>
  /** How many such events the journal holds: more than `events` when the page cut them. */
  readonly total: number
  readonly kind: EventKind
  /** The subscription as the editor holds it now, saved or not. */
  readonly subscription: Subscription
  /** The agent its letters would offer, as a session would; `null` for none. */
  readonly offer: LetterOffer | null
  readonly now: number
  /** The machine's time zone, for `{{ at }}`. */
  readonly zone: string
  /** The label of a target no run of the agent names (`elsewhere`). */
  readonly labelOf: (entity: EntityRef) => string
}

/** The text of the letter a session would have read for `event` on `target`. */
const letterOf = (
  listen: SessionListen,
  input: RehearsalInput,
  event: DaiveEvent,
  target: string,
): string =>
  eventLetterOf(
    [
      {
        id: event.id,
        name: event.name,
        listen: listen.id,
        target,
        at: event.at,
        text: renderTemplate(listen.say, eventInputsOf(input.kind, event, target, input.zone)).text,
      },
    ],
    input.offer === null ? [] : [input.offer],
    0,
  )

/** Whether `run` had a session that could listen at `at`: from its start to a day after its end. */
const listeningAt = (run: RunSummary, at: number, now: number): boolean =>
  run.startedAt !== null && run.startedAt <= at && at <= (run.endedAt ?? now) + LISTEN_ACTIVE_MS

/**
 * The last 30 days of the journal replayed against the runs of an agent, for one subscription:
 * how many events had its name (`matched`), how many passed its filter (`passed`; a filter that
 * does not read lets every one through, as the editor says), and how many reached one of its runs
 * while a session of it could listen (`reached`): from its start until a day after its end, about
 * one of its targets, not Daive's own nor recorded by that run itself (`listenMatches`). It acts
 * as if its sessions had stayed active: it does not read their history. Each event reaches the
 * latest run listening to it, once. Its letters are the very text a session would read
 * (`eventLetterOf`). When none reached a run, the latest that passed on any target (`elsewhere`).
 * Pure.
 */
export const rehearse = (input: RehearsalInput): Rehearsal => {
  const { kind, now } = input
  const since = now - REHEARSAL_WINDOW_MS
  const listen = listenOf(input.subscription)
  const reads = parseFilter(eventGrammar(kind), listen.where)._tag !== "Error"
  const counted: SessionListen = reads ? listen : { ...listen, where: "" }
  const runs = input.runs
    .filter(
      (run) =>
        run.shadow !== true &&
        run.startedAt !== null &&
        run.startedAt <= now &&
        (run.endedAt ?? now) + LISTEN_ACTIVE_MS >= since,
    )
    .toSorted((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
  const named = input.events
    .filter(
      (event) =>
        event.name === input.subscription.on &&
        event.at >= since &&
        event.at <= now &&
        event.scope?.byDaive !== true,
    )
    .toSorted((a, b) => b.at - a.at)
  const passed = named.filter((event) =>
    eventMatches(kind, { name: counted.on, entity: null, where: counted.where }, event),
  )
  const hits: Array<Rehearsal["hits"][number]> = []
  const across = new Set<string>()
  let reached = 0
  for (const event of passed) {
    let found: { readonly run: RunSummary; readonly target: LabelledRef } | null = null
    for (const run of runs) {
      if (!listeningAt(run, event.at, now) || event.scope?.run === run.id) continue
      const target = listenMatches(counted, Object.values(run.targets).flat(), kind, event, "")
      if (target !== null) {
        found = { run, target }
        break
      }
    }
    if (found === null) continue
    reached += 1
    across.add(found.run.id)
    if (hits.length < REHEARSAL_HITS) {
      hits.push({
        at: event.at,
        target: found.target,
        run: found.run.id,
        letter: letterOf(listen, input, event, found.target.label),
      })
    }
  }
  const latest = reached === 0 ? passed.find((event) => event.entity !== undefined) : undefined
  const elsewhere =
    latest?.entity === undefined
      ? null
      : (() => {
          const entity = latest.entity
          const label = input.labelOf(entity)
          return {
            at: latest.at,
            target: { kind: entity.kind, id: entity.id, label },
            letter: letterOf(listen, input, latest, label),
          }
        })()
  return {
    runs: runs.length,
    across: across.size,
    matched: named.length,
    passed: passed.length,
    reached,
    hits,
    elsewhere,
    capped: input.total > input.events.length ? input.events.length : null,
  }
}
