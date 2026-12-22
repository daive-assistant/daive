import { Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { LoopDocument } from "./document.ts"
import { LoopView } from "./loop.ts"

/** A loop I keep, as the plugin holds its file. One that does not read is listed, with why. */
export const LoopEntry = Schema.Struct({
  /** The file's name without `.json`: the loop's action is `loop:<name>`. */
  name: Schema.String,
  /** `null`: the file does not read. */
  document: Schema.NullOr(LoopDocument),
  /** Why it cannot be launched; none: it is an action. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save or a removal names it as its `base`. */
  digest: Schema.String,
  /** Its path. */
  file: Schema.String,
})
export type LoopEntry = typeof LoopEntry.Type

/** What a run was launched with, for its line in the list: a summary of a run has no inputs. */
export const LoopRunHead = Schema.Struct({
  run: Schema.String,
  goal: Schema.String,
  check: Schema.NullOr(Schema.String),
  /** As I wrote it (`# failed = 0`); `null`: none, or no check. */
  until: Schema.NullOr(Schema.String),
})
export type LoopRunHead = typeof LoopRunHead.Type

/** The most runs the list of loops shows, the latest first. */
export const RUNS_LISTED = 200

/**
 * The calls of the loops' pages and of a loop's panel. « Try it » and the launch are not among
 * them: they are the core's `TryCommand` and `Launch`.
 */
export class LoopRpcs extends RpcGroup.make(
  /** The rounds of a run, at once then on every change; `null`: no longer kept. */
  Rpc.make("WatchLoopRun", {
    payload: { run: Schema.String },
    success: Schema.NullOr(LoopView),
    error: Refused,
    stream: true,
  }),
  /** The end of what the check said after round `n`; `null`: no longer kept. */
  Rpc.make("ReadRoundOutput", {
    payload: { run: Schema.String, n: Schema.Int },
    success: Schema.NullOr(Schema.String),
    error: Refused,
  }),
  /** `now`: do not wait any longer. `goOn`: what the wait offers. Refused when there is nothing of the kind to do. */
  Rpc.make("OrderLoop", {
    payload: { run: Schema.String, order: Schema.Literals(["now", "goOn"]) },
    error: Refused,
  }),
  /** What each run of a loop was launched with, the latest first (`RUNS_LISTED`): again when one starts or goes. */
  Rpc.make("WatchLoopHeads", { success: Schema.Array(LoopRunHead), stream: true }),
  /** Every loop I keep, by name: at once, then on every change of a file. */
  Rpc.make("WatchLoops", { success: Schema.Array(LoopEntry), stream: true }),
  /**
   * Writes a loop: a new file named after its label with `name: null`, else the file `name` read as
   * `base`. Refused with its issues when it could not run, and when the file changed since.
   */
  Rpc.make("SaveLoop", {
    payload: {
      name: Schema.NullOr(Schema.String),
      document: LoopDocument,
      base: Schema.NullOr(Schema.String),
    },
    success: LoopEntry,
    error: Refused,
  }),
  /** Deletes the file `name`, read as `base`; the runs it had stay. */
  Rpc.make("DeleteLoop", {
    payload: { name: Schema.String, base: Schema.String },
    error: Refused,
  }),
) {}
