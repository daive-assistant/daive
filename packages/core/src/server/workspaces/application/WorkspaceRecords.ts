import type { Refused } from "@daive/sdk/contracts"
import { WorkspacesMessages } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Semaphore, type Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  WORKSPACES_FILE,
  WORKSPACES_FILE_SPEC,
  type WorkspaceRecord,
} from "../domain/workspacesFile.ts"
import { refused } from "./refusals.ts"

/**
 * What Daive keeps of its workspaces, in `workspaces.json` v1: id, name, folder, worktree policy
 * and the worktrees it created. Internal to the context: `Workspaces` is its public face.
 */
export class WorkspaceRecords extends Context.Service<
  WorkspaceRecords,
  {
    readonly all: Effect.Effect<ReadonlyArray<WorkspaceRecord>>
    readonly changes: Stream.Stream<ReadonlyArray<WorkspaceRecord>>
    readonly get: (id: string) => Effect.Effect<WorkspaceRecord, Refused>
    /**
     * Changes the records, one change at a time: `f` reads them and gives its answer with the
     * records to keep, or refuses and nothing changes.
     */
    readonly change: <A, E, R>(
      f: (
        current: ReadonlyArray<WorkspaceRecord>,
      ) => Effect.Effect<readonly [A, ReadonlyArray<WorkspaceRecord>], E, R>,
    ) => Effect.Effect<A, E, R>
    /** Something changed in a checkout (a worktree made or removed): watchers read git again. */
    readonly touch: Effect.Effect<void>
    readonly touched: Stream.Stream<number>
  }
>()("@daive/core/server/workspaces/WorkspaceRecords") {
  static readonly layer = Layer.effect(
    WorkspaceRecords,
    Effect.gen(function* () {
      const home = yield* Home
      const file = yield* Effect.orDie(home.file(WORKSPACES_FILE, WORKSPACES_FILE_SPEC))
      const ref = yield* SubscriptionRef.make((yield* file.read).workspaces)
      const lock = yield* Semaphore.make(1)
      const touches = yield* SubscriptionRef.make(0)

      const get = Effect.fn("workspaces.WorkspaceRecords.get")((id: string) =>
        Effect.flatMap(SubscriptionRef.get(ref), (records) => {
          const found = records.find((record) => record.id === id)
          return found === undefined
            ? Effect.fail(refused(WorkspacesMessages.text("unknown", { id })))
            : Effect.succeed(found)
        }),
      )

      return WorkspaceRecords.of({
        all: SubscriptionRef.get(ref),
        changes: SubscriptionRef.changes(ref),
        get,
        change: Effect.fn("workspaces.WorkspaceRecords.change")((f) =>
          lock.withPermits(1)(
            Effect.gen(function* () {
              const [answer, next] = yield* f(yield* SubscriptionRef.get(ref))
              yield* file.write({ version: 1, workspaces: next })
              yield* SubscriptionRef.set(ref, next)
              return answer
            }),
          ),
        ),
        touch: SubscriptionRef.update(touches, (n) => n + 1),
        touched: SubscriptionRef.changes(touches),
      })
    }),
  )
}
