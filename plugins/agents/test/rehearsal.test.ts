import {
  type DaiveEvent,
  type EventKind,
  type LabelledRef,
  LISTEN_ACTIVE_MS,
  literal,
  parseEventLetter,
  type RunSummary,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  REHEARSAL_WINDOW_MS,
  type RehearsalInput,
  rehearse,
} from "../src/server/domain/rehearsal.ts"
import type { Subscription } from "../src/shared/document.ts"

const CONFLICTS = "gitlab.merge_request.conflicts"
const MR = "gitlab.merge_request"
const MR_42: LabelledRef = { kind: MR, id: "1:42", label: "team/api!42" }
const MR_17: LabelledRef = { kind: MR, id: "2:17", label: "team/web!17" }
const HOUR = 3_600_000
const NOW = 1_766_000_000_000

const kind: EventKind = {
  name: CONFLICTS,
  owner: "gitlab",
  label: literal("Has conflicts"),
  description: "A merge request conflicts with its target branch.",
  data: { record: { state: { choice: ["opened", "merged"] } } },
  entity: MR,
  version: 1,
}

/** A run of the agent: only what the rehearsal reads of it. */
const run = (
  id: string,
  targets: ReadonlyArray<LabelledRef>,
  startedAt: number | null,
  endedAt: number | null,
  more: Partial<RunSummary> = {},
): RunSummary =>
  ({
    id,
    subject: { kind: "agent", name: "fix-the-pipeline" },
    targets: { mr: targets },
    startedAt,
    endedAt,
    ...more,
  }) as unknown as RunSummary

let seq = 0
const event = (at: number, on: LabelledRef, more: Partial<DaiveEvent> = {}): DaiveEvent => {
  seq += 1
  return {
    id: `ev-${seq}`,
    name: CONFLICTS,
    at,
    source: { owner: "gitlab" },
    data: { state: "opened" },
    trust: "team",
    entity: { kind: on.kind, id: on.id },
    ...more,
  }
}

const subscription: Subscription = {
  on: CONFLICTS,
  say: "{{ target }} now conflicts with its target branch.",
  offer: "rebase",
}

const input = (more: Partial<RehearsalInput>): RehearsalInput => ({
  runs: [],
  events: [],
  total: 0,
  kind,
  subscription,
  offer: { key: "rebase", label: "Rebase", start: "ask" },
  now: NOW,
  zone: "UTC",
  labelOf: (entity) => (entity.id === MR_17.id ? MR_17.label : entity.id),
  ...more,
})

describe("rehearse", () => {
  it("counts the events of its name that reached one of its runs while a session listened", () => {
    const runs = [
      run("r1", [MR_42], NOW - 10 * 24 * HOUR, NOW - 10 * 24 * HOUR + HOUR),
      run("r2", [MR_42], NOW - 2 * HOUR, null),
      run("r3", [MR_17], NOW - 5 * 24 * HOUR, NOW - 5 * 24 * HOUR + HOUR),
    ]
    const events = [
      // During r2, still running.
      event(NOW - HOUR, MR_42),
      // A day after r1 ended: still heard; three days after: not.
      event(NOW - 10 * 24 * HOUR + 2 * HOUR, MR_42),
      event(NOW - 7 * 24 * HOUR, MR_42),
      // On a target none of its runs had at that time.
      event(NOW - 3 * HOUR, MR_17),
      // Daive's own, never heard.
      event(NOW - 30 * 60_000, MR_42, { scope: { byDaive: true } }),
      // Recorded by the run itself.
      event(NOW - 20 * 60_000, MR_42, { scope: { run: "r2" } }),
    ].toReversed()
    const rehearsal = rehearse(input({ runs, events, total: events.length }))
    assert.deepStrictEqual(
      [rehearsal.runs, rehearsal.across, rehearsal.matched, rehearsal.passed, rehearsal.reached],
      [3, 2, 5, 5, 2],
    )
    assert.deepStrictEqual(
      rehearsal.hits.map((hit) => [hit.run, hit.target.label]),
      [
        ["r2", "team/api!42"],
        ["r1", "team/api!42"],
      ],
    )
    assert.isNull(rehearsal.elsewhere)
    assert.isNull(rehearsal.capped)
  })

  it("shows the very letter a session would read, with what it offers", () => {
    const runs = [run("r1", [MR_42], NOW - 2 * HOUR, null)]
    const heard = event(NOW - HOUR, MR_42)
    const [hit] = rehearse(input({ runs, events: [heard], total: 1 })).hits
    const letter = parseEventLetter(hit?.letter ?? "")
    assert.deepStrictEqual(
      letter?.events.map((one) => [one.id, one.name, one.listen, one.target, one.at]),
      [[heard.id, CONFLICTS, `${CONFLICTS}>rebase`, "team/api!42", heard.at]],
    )
    assert.deepStrictEqual(letter?.offers, [{ key: "rebase", label: "Rebase", start: "ask" }])
    assert.include(hit?.letter ?? "", "team/api!42 now conflicts with its target branch.")
    // No agent offered: no <offer>.
    const bare = rehearse(input({ runs, events: [heard], total: 1, offer: null })).hits[0]
    assert.deepStrictEqual(parseEventLetter(bare?.letter ?? "")?.offers, [])
  })

  it("counts by its filter, and only by its name when the filter does not read", () => {
    const runs = [run("r1", [MR_42], NOW - 5 * HOUR, null)]
    const events = [
      event(NOW - HOUR, MR_42, { data: { state: "merged" } }),
      event(NOW - 2 * HOUR, MR_42),
    ]
    const filtered = rehearse(
      input({ runs, events, total: 2, subscription: { ...subscription, where: "state:opened" } }),
    )
    assert.deepStrictEqual([filtered.matched, filtered.passed, filtered.reached], [2, 1, 1])
    const unread = rehearse(
      input({ runs, events, total: 2, subscription: { ...subscription, where: "(state" } }),
    )
    assert.deepStrictEqual([unread.matched, unread.passed, unread.reached], [2, 2, 2])
  })

  it("keeps the five newest, and leaves out what is older than 30 days or another name's", () => {
    const runs = [run("r1", [MR_42], NOW - 40 * 24 * HOUR, null)]
    const events = [
      ...Array.from({ length: 7 }, (_, n) => event(NOW - (n + 1) * HOUR, MR_42)),
      event(NOW - REHEARSAL_WINDOW_MS - HOUR, MR_42),
      event(NOW - HOUR, MR_42, { name: "gitlab.merge_request.merged" }),
    ]
    const rehearsal = rehearse(input({ runs, events, total: events.length }))
    assert.deepStrictEqual([rehearsal.matched, rehearsal.reached], [7, 7])
    assert.deepStrictEqual(
      rehearsal.hits.map((hit) => hit.at),
      [1, 2, 3, 4, 5].map((n) => NOW - n * HOUR),
    )
  })

  it("gives the latest on any target when nothing reached its runs, and says it never ran", () => {
    const events = [event(NOW - 3 * HOUR, MR_17), event(NOW - 9 * HOUR, MR_42)]
    const never = rehearse(input({ events, total: 2 }))
    assert.deepStrictEqual([never.runs, never.reached, never.hits.length], [0, 0, 0])
    assert.deepStrictEqual(never.elsewhere?.target, MR_17)
    assert.include(never.elsewhere?.letter ?? "", "team/web!17 now conflicts")
    // A run that ended more than a day before the event does not hear it.
    const ended = rehearse(
      input({
        runs: [run("r1", [MR_17], NOW - 5 * 24 * HOUR, NOW - 5 * 24 * HOUR + LISTEN_ACTIVE_MS)],
        events,
        total: 2,
      }),
    )
    assert.deepStrictEqual([ended.runs, ended.reached], [1, 0])
    assert.isNotNull(ended.elsewhere)
    assert.isNull(rehearse(input({})).elsewhere)
  })

  it("leaves out dry runs and runs that never started, and says when the journal held more", () => {
    const runs = [
      run("r1", [MR_42], NOW - HOUR, null, { shadow: true }),
      run("r2", [MR_42], null, null),
    ]
    const rehearsal = rehearse(input({ runs, events: [event(NOW - 1, MR_42)], total: 800 }))
    assert.deepStrictEqual([rehearsal.runs, rehearsal.reached, rehearsal.capped], [0, 0, 1])
  })
})
