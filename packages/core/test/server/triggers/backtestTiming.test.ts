import { join } from "node:path"
import { calendarDayOf } from "@daive/sdk/i18n"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { EVENTS_FOLDER, Events, EventsLive } from "../../../src/server/events/index.ts"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { backtestOf } from "../../../src/server/triggers/domain/backtest.ts"

/**
 * The replay of the rule editor (`ListBacktest`, asked 400 ms after each keystroke) on 7 loaded
 * days: 20,000 events a day, 300 of them the rule's. Its target is 200 ms (spec 21); the bound
 * asserted here is wider, so that a loaded machine does not fail it. Measured on a laptop: about
 * 85 ms for the read of the 7 days and 17 ms for the replay.
 */
const TARGET_MS = 200
const BOUND_MS = 2_000
const DAY = 86_400_000
const PER_DAY = 20_000
const OF_THE_RULE = 300
const RULE_EVENT = "forge.merge_request.pushed"
const OTHERS = [
  "forge.merge_request.updated",
  "forge.pipeline.finished",
  "forge.discussion.added",
  "tracker.issue.changed",
]

const fileDayOf = (at: number) => new Date(at).toISOString().slice(0, 10).replaceAll("-", "")

/** One kept day's file: `PER_DAY` events, every `PER_DAY / OF_THE_RULE`-th the rule's. */
const dayFile = (start: number): string => {
  const step = Math.floor(PER_DAY / OF_THE_RULE)
  const lines: Array<string> = []
  for (let i = 0; i < PER_DAY; i++) {
    const at = start + Math.floor((i * DAY) / PER_DAY)
    const name = i % step === 0 ? RULE_EVENT : (OTHERS[i % OTHERS.length] ?? RULE_EVENT)
    const mr = String(100 + (i % 40))
    lines.push(
      JSON.stringify({
        id: `ev-${at.toString(36)}-${i.toString(36).padStart(8, "0")}`,
        name,
        at,
        source: { owner: "forge", label: `team/api!${mr}` },
        data: { sha: `sha${i}`, stage: "test", status: "success" },
        trust: "own",
        entity: { kind: "forge.merge_request", id: mr },
      }),
    )
  }
  return `${lines.join("\n")}\n`
}

describe("the replay of a rule on 7 loaded days", () => {
  it.live(
    "reads the days and replays one rule within its bound",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-backtest-" })
        const layer = EventsLive.pipe(
          Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
        )
        yield* Effect.gen(function* () {
          const events = yield* Events
          // Written once the events started: what it holds in memory is not what is measured.
          const today = Date.UTC(
            new Date().getUTCFullYear(),
            new Date().getUTCMonth(),
            new Date().getUTCDate(),
          )
          const folder = join(directory, EVENTS_FOLDER)
          yield* fs.makeDirectory(folder, { recursive: true })
          for (let back = 7; back >= 1; back--) {
            const start = today - back * DAY
            yield* fs.writeFileString(join(folder, `${fileDayOf(start)}.jsonl`), dayFile(start))
          }

          const from = Date.now() - 7 * DAY
          const began = performance.now()
          const kept = yield* events.since(from, [RULE_EVENT])
          const read = performance.now()
          const result = backtestOf({ on: [RULE_EVENT], where: {} }, kept.events, {
            from: Math.max(from, kept.keptFrom),
            cut: kept.keptFrom > from,
            guard: { perRuleDay: 20, depth: 3 },
            dayOf: (at) => calendarDayOf(at, "Europe/Paris"),
            workspaceOf: () => undefined,
          })
          const done = performance.now()

          assert.isAbove(kept.events.length, 5 * OF_THE_RULE)
          assert.isAbove(result.started, 0)
          const total = done - began
          // The figure, for whoever reads the run: the target is TARGET_MS.
          console.info(
            `backtest on 7 days of ${PER_DAY} events: read ${Math.round(read - began)} ms, replay ${Math.round(done - read)} ms (target ${TARGET_MS} ms)`,
          )
          assert.isBelow(total, BOUND_MS)
        }).pipe(Effect.scoped, Effect.provide(layer))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )
})
