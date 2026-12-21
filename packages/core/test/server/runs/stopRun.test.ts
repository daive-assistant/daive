import { literal, Refused, type Run } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, type Fiber, SubscriptionRef } from "effect"
import type { RunReceipts } from "../../../src/server/runs/application/RunReceipts.ts"
import type { RunStore } from "../../../src/server/runs/application/RunStore.ts"
import { stopRunWith } from "../../../src/server/runs/application/stopRun.ts"
import type { LinkedSessions } from "../../../src/server/runs/index.ts"
import { keyOf } from "../../helpers.ts"
import { storedRun } from "./runsKit.ts"

/** What `stopRunWith` reads of the store: its runs in memory, and the fibers of their bodies. */
const storeOf = (
  runs: SubscriptionRef.SubscriptionRef<ReadonlyMap<string, Run>>,
  fibers: Map<string, Fiber.Fiber<unknown, unknown>>,
): RunStore["Service"] => {
  const get = (id: string) =>
    Effect.flatMap(SubscriptionRef.get(runs), (all) => {
      const run = all.get(id)
      return run === undefined
        ? Effect.fail(new Refused({ message: literal("gone") }))
        : Effect.succeed(run)
    })
  return {
    runs,
    get,
    update: (id: string, f: (run: Run, now: number) => Run) =>
      Effect.gen(function* () {
        const next = f(yield* get(id), 100)
        yield* SubscriptionRef.update(runs, (all) => new Map(all).set(id, next))
        return next
      }),
    fiberOf: (id: string) => Effect.sync(() => fibers.get(id)),
    untrack: (id: string) => Effect.sync(() => void fibers.delete(id)),
  } as unknown as RunStore["Service"]
}

describe("stopRunWith", () => {
  it.live("stops a run's body first, then its live steps, and the turns of its sessions", () =>
    Effect.gen(function* () {
      const step = { _tag: "Run", run: "run-1", step: "a#1" } as const
      const runs = yield* SubscriptionRef.make<ReadonlyMap<string, Run>>(
        new Map(
          [
            storedRun(0, "run-1", "running", 0, { sessions: ["s-1"] }),
            storedRun(0, "run-2", "waiting", 0, {
              parent: "run-1",
              launchedBy: step,
              sessions: ["s-2"],
            }),
            // Ended already: as it is.
            storedRun(0, "run-3", "succeeded", 0, { parent: "run-1", launchedBy: step }),
            storedRun(0, "run-4", "running", 0),
            // A step still in the queue, which its parent's restart kept: no body, nothing to
            // interrupt, and it never starts once its parent is stopped.
            storedRun(0, "run-5", "queued", 0, { parent: "run-1", launchedBy: step }),
          ].map((run) => [run.id, run]),
        ),
      )
      const order: Array<string> = []
      const bodyOf = (id: string) =>
        Effect.forkChild(
          Effect.onInterrupt(Effect.never, () => Effect.sync(() => order.push(id))),
          { startImmediately: true },
        )
      const fibers = new Map<string, Fiber.Fiber<unknown, unknown>>([
        ["run-1", yield* bodyOf("run-1")],
        ["run-2", yield* bodyOf("run-2")],
        ["run-4", yield* bodyOf("run-4")],
      ])
      const interrupted: Array<string> = []
      const sessions = {
        halt: (id: string) => Effect.sync(() => void interrupted.push(id)),
      } as unknown as LinkedSessions["Service"]
      const receipts = {
        close: () => Effect.succeed({ receipt: null, changed: null }),
      } as unknown as RunReceipts["Service"]
      const { stop } = stopRunWith(storeOf(runs, fibers), sessions, receipts)

      yield* stop("run-1")
      const after = yield* SubscriptionRef.get(runs)
      assert.deepStrictEqual(
        ["run-1", "run-2", "run-3", "run-4", "run-5"].map((id) => after.get(id)?.status),
        ["cancelled", "cancelled", "succeeded", "running", "cancelled"],
      )
      assert.deepStrictEqual(order, ["run-1", "run-2"])
      assert.deepStrictEqual(interrupted, ["s-2", "s-1"])
      assert.deepStrictEqual([...fibers.keys()], ["run-4"])
      assert.strictEqual(keyOf(after.get("run-1")?.error), "core.run.stopped")
      // Ended: nothing left to stop.
      assert.strictEqual(keyOf(yield* Effect.flip(stop("run-1"))), "core.run.ended")
    }),
  )
})
