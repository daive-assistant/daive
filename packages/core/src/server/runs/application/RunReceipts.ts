import { mergeReceipts, type ReceiptSummary, type Run, type RunChanges } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Option } from "effect"
import { GitReads } from "../../workspaces/index.ts"
import { SESSION_KIND } from "../domain/notices.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"

/** The longest a read of a receipt waits: past it, the run ends without what it could not read. */
const READ_AT_MOST = "5 seconds"

/** What a run keeps of its receipt when it ends. */
export interface RunSeen {
  readonly receipt: ReceiptSummary | null
  readonly changed: RunChanges | null
}

/**
 * `next`, the end `current` moves to, with what Daive saw; `current` as it was when it did not
 * move (an end that came first wins, its receipt with it).
 */
export const sealed = (current: Run, next: Run, seen: RunSeen): Run =>
  next.status === current.status ? next : { ...next, ...seen }

/** What a run keeps when nothing could be read. */
const UNSEEN: RunSeen = { receipt: null, changed: null }

/**
 * What Daive saw a run do: where its folder stood as it began (`begin`), and as it ends (`close`)
 * the receipts of its sessions as one and what git counts since then. Neither ever fails, and
 * neither waits longer than 5 s. The core's `session` kind has none: its body ends at the first
 * message, before Claude did anything.
 */
export class RunReceipts extends Context.Service<
  RunReceipts,
  {
    /** HEAD of the folder at `path` when it has no change; `null` otherwise, or without git. */
    readonly begin: (path: string) => Effect.Effect<string | null>
    /** The receipt of `run`'s sessions (`mergeReceipts`) and what changed since its `base`. */
    readonly close: (run: Run) => Effect.Effect<RunSeen>
  }
>()("@daive/core/server/runs/RunReceipts") {
  static readonly layer = Layer.effect(
    RunReceipts,
    Effect.gen(function* () {
      const git = yield* GitReads
      const sessions = yield* LinkedSessions

      const begin = Effect.fn("runs.RunReceipts.begin")(function* (path: string) {
        return yield* Effect.gen(function* () {
          const changed = yield* git.changedCount(path)
          return changed === 0 ? yield* git.head(path) : null
        }).pipe(
          Effect.timeoutOption(READ_AT_MOST),
          Effect.map(Option.getOrNull),
          Effect.orElseSucceed(() => null),
        )
      })

      /** The summaries of the sessions of `run` that have one, as the stop reads them. */
      const receiptsOf = (run: Run) =>
        Effect.forEach(run.sessions, (id) =>
          sessions.get(id).pipe(
            Effect.map((session) => session.receipt),
            Effect.orElseSucceed(() => null),
          ),
        ).pipe(Effect.map((all) => all.filter((one) => one !== null)))

      const close = Effect.fn("runs.RunReceipts.close")(function* (run: Run) {
        if (run.subject.kind === SESSION_KIND) return UNSEEN
        const receipt = yield* receiptsOf(run).pipe(
          Effect.map(mergeReceipts),
          Effect.timeoutOption(READ_AT_MOST),
          Effect.map(Option.getOrNull),
        )
        // Without a session, no card: git is not asked.
        const changed =
          run.base === null || receipt === null
            ? null
            : yield* git
                .changedSince(run.placement.path, run.base)
                .pipe(Effect.timeoutOption(READ_AT_MOST), Effect.map(Option.getOrNull))
        return { receipt, changed }
      })

      return RunReceipts.of({ begin, close })
    }),
  )
}
