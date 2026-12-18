import { keyedDiff, type SessionHoldup, type SessionTask } from "@daive/sdk/contracts"

/**
 * The one emitter of a session's tasks, pure: what goes out now, computed when it goes out and
 * never when a change is offered, so that a progress held back cannot overwrite an end that came
 * after it. A change of state, or the end of a call Claude waited on, leaves at once and carries
 * what waited; a progress leaves 4 times a second at most; what Claude waits on leaves once it
 * waited `HOLDUP_AFTER_MS`, so that an `ls` does not blink.
 */

/** How often what only counts (tokens, tools, the last tool, a retry) leaves at most. */
export const PROGRESS_EVERY_MS = 250
/** How long Claude waits on a call before it is told. */
export const HOLDUP_AFTER_MS = 2_000

/** What the book shows now: its tasks, and what Claude waits on. */
export interface Shown {
  readonly tasks: ReadonlyArray<SessionTask>
  readonly holdup: SessionHoldup | null
}

/** What the emitter sent last, and when. */
export interface Sent {
  /** The tasks as sent, by id: an object that did not change stays the one that was sent. */
  readonly tasks: ReadonlyMap<string, SessionTask>
  readonly holdup: SessionHoldup | null
  readonly at: number
}

/** A change as it leaves: the first of a stream is a reset. */
export interface TasksChange {
  readonly reset: boolean
  readonly put: ReadonlyArray<SessionTask>
  readonly gone: ReadonlyArray<string>
  readonly holdup: SessionHoldup | null
}

export interface NextSend {
  /** What leaves now; `null`: nothing. */
  readonly change: TasksChange | null
  /** What was sent last, once this left. */
  readonly sent: Sent
  /** When to look again, though nothing changes; `null`: on the next change only. */
  readonly wakeAt: number | null
}

const sameUsage = (a: SessionTask["usage"], b: SessionTask["usage"]) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.tokens === b.tokens &&
    a.tools === b.tools &&
    a.durationMs === b.durationMs)

const sameRetry = (a: SessionTask["retry"], b: SessionTask["retry"]) =>
  a === b ||
  (a !== null && b !== null && a.attempt === b.attempt && a.of === b.of && a.status === b.status)

/** What a task is, apart from what it counts: a change of it leaves at once. */
const sameState = (a: SessionTask, b: SessionTask) =>
  a.parent === b.parent &&
  a.toolUse === b.toolUse &&
  a.kind === b.kind &&
  a.label === b.label &&
  a.detail === b.detail &&
  a.background === b.background &&
  a.state === b.state &&
  a.cause === b.cause &&
  a.startedAt === b.startedAt &&
  a.endedAt === b.endedAt

/** Two tasks that show the same. */
export const sameTask = (a: SessionTask, b: SessionTask) =>
  a === b ||
  (sameState(a, b) &&
    sameUsage(a.usage, b.usage) &&
    a.lastTool === b.lastTool &&
    a.summary === b.summary &&
    sameRetry(a.retry, b.retry))

export const sameHoldup = (a: SessionHoldup | null, b: SessionHoldup | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.toolUse === b.toolUse &&
    a.tool === b.tool &&
    a.label === b.label &&
    a.task === b.task &&
    a.since === b.since &&
    a.canBackground === b.canBackground)

/** What leaves now, from what was `sent` (`null`: nothing yet) and what the book `shown`s. */
export const nextSend = (sent: Sent | null, shown: Shown, now: number): NextSend => {
  const told = shown.holdup !== null && now - shown.holdup.since >= HOLDUP_AFTER_MS
  const holdup = told ? shown.holdup : null
  const holdupAt = shown.holdup !== null && !told ? shown.holdup.since + HOLDUP_AFTER_MS : null
  // An object that shows the same stays the one that was sent.
  const tasks = new Map<string, SessionTask>()
  for (const task of shown.tasks) {
    const held = sent?.tasks.get(task.id)
    tasks.set(task.id, held !== undefined && sameTask(held, task) ? held : task)
  }
  if (sent === null) {
    return {
      change: { reset: true, put: [...tasks.values()], gone: [], holdup },
      sent: { tasks, holdup, at: now },
      wakeAt: holdupAt,
    }
  }
  const diff = keyedDiff(sent.tasks, tasks, (a, b) => a === b)
  const holdupMoved = !sameHoldup(sent.holdup, holdup)
  if (diff === null && !holdupMoved) return { change: null, sent, wakeAt: holdupAt }
  const urgent =
    holdupMoved ||
    (diff !== null &&
      (diff.gone.length > 0 ||
        diff.put.some((task) => {
          const before = sent.tasks.get(task.id)
          return before === undefined || !sameState(before, task)
        })))
  const due = sent.at + PROGRESS_EVERY_MS
  if (!urgent && now < due) {
    return {
      change: null,
      sent,
      wakeAt: holdupAt === null ? due : Math.min(due, holdupAt),
    }
  }
  return {
    change: {
      reset: false,
      put: diff?.put ?? [],
      gone: diff?.gone ?? [],
      holdup: holdupMoved ? holdup : sent.holdup,
    },
    sent: { tasks, holdup: holdupMoved ? holdup : sent.holdup, at: now },
    wakeAt: holdupAt,
  }
}
