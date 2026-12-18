import { fileURLToPath } from "node:url"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { benchPass } from "./main.ts"
import { mediansOf, reportOf } from "./report.ts"

/** The project of the sandbox's tests: one plugin, whose seed `ready` holds a session. */
const PROJECT = fileURLToPath(new URL("../../test/fixtures/project", import.meta.url))

describe("pnpm bench", () => {
  it.live(
    "runs a pass of 20 entries and reports it, whatever its numbers",
    () =>
      Effect.gen(function* () {
        const pass = yield* benchPass({
          project: PROJECT,
          heavy: { resting: 2, entries: 20, turns: 2, runs: 3 },
          pace: 5,
        })
        assert.isAtLeast(pass.replayMs, 0)
        assert.isAbove(pass.entryLagsMs.length, 0, "the writers' entries reached the client")
        assert.isAbove(pass.bytesPerSecond, 0)
        const report = reportOf(mediansOf([pass]), null)
        assert.include(report, "replayMs")
        assert.include(report, "bytesPerSecond")
      }),
    120_000,
  )
})
