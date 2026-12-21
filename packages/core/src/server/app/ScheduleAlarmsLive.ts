import {
  type Alarm,
  CLOCK_DUE_EVENT,
  CORE_EVENTS_OWNER,
  type Ring,
  type Rule,
  ruleKeyOf,
} from "@daive/sdk/contracts"
import { Effect, Layer, Stream } from "effect"
import { Alarms } from "../clock/index.ts"
import { Events } from "../events/index.ts"
import { Rules } from "../triggers/index.ts"

/** The owner of the rules' alarms: `rule/<owner>/<id>`. */
const OWNER = "rule"

/**
 * The alarm of `rule`, a rule that starts at a time and is on; `null` for any other. Nothing rings
 * before its `since`, nor before its pause ends (`notBefore`): the pause ends by itself, even when
 * Daive was off then.
 */
export const scheduleAlarmOf = (rule: Rule): Alarm | null =>
  rule.enabled && rule.schedule !== undefined
    ? {
        id: `${OWNER}/${ruleKeyOf(rule)}`,
        when: rule.schedule.when,
        late: rule.schedule.late,
        since: Math.max(rule.since, rule.schedule.notBefore ?? rule.since),
      }
    : null

/** What a ring of a rule's alarm records: `core.clock.due`, once per due time (its key). */
export const dueEventOf = (ring: Ring) => ({
  name: CLOCK_DUE_EVENT,
  key: `${ring.alarm}@${ring.dueAt}`,
  data: {
    rule: ring.alarm.slice(OWNER.length + 1),
    dueAt: ring.dueAt,
    lateMinutes: Math.max(0, Math.round(ring.lateMs / 60_000)),
    missed: ring.missed,
    why: ring.why,
    run: ring.run,
  },
  source: { owner: CORE_EVENTS_OWNER },
  trust: "own" as const,
})

/**
 * The alarms of the rules that start at a time, wired by the app since the rules know neither the
 * clock nor the events: one per such rule that is on (`rule/<owner>/<id>`, from its `since`, set
 * again when it changes, cancelled when it is off or gone), whose ring is a short write, the event
 * `core.clock.due`, keyed by the alarm and its due time so that a ring seen twice records once. The
 * firing engine reads it as any event, and fires the rule.
 */
export const ScheduleAlarmsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const rules = yield* Rules
    const alarms = yield* Alarms
    const events = yield* Events

    yield* alarms.handle(OWNER, (ring) =>
      events.dispatch(dueEventOf(ring)).pipe(
        Effect.asVoid,
        // A refusal is a defect of this wiring: the ring fails, and rings again at the next look.
        Effect.orDie,
      ),
    )

    /** The alarms set now, by their id, as they were set. */
    const set = new Map<string, string>()
    const syncAlarms = (all: ReadonlyArray<Rule>) =>
      Effect.gen(function* () {
        const wanted = new Map<string, Alarm>()
        for (const rule of all) {
          const alarm = scheduleAlarmOf(rule)
          if (alarm !== null) wanted.set(alarm.id, alarm)
        }
        for (const id of [...set.keys()]) {
          if (wanted.has(id)) continue
          yield* alarms.cancel(id)
          set.delete(id)
        }
        for (const [id, alarm] of wanted) {
          const seen = JSON.stringify(alarm)
          if (set.get(id) === seen) continue
          yield* alarms.set(alarm)
          set.set(id, seen)
        }
      })

    // Set again before the clock opens (`ClockStart`): a due time passed while Daive was off rings.
    yield* syncAlarms(yield* rules.list)
    yield* rules.changes.pipe(Stream.runForEach(syncAlarms), Effect.forkScoped)
  }),
)
