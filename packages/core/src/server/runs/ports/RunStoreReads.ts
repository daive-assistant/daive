import type { RunStores } from "@daive/sdk/server"
import { Context } from "effect"

/**
 * The port through which the body of a run reads the plugins' stores (`RunScope.stores`), by whole
 * names. The runs mark the run that reads; its adapter is in `app/`, which sees the store.
 */
export class RunStoreReads extends Context.Service<RunStoreReads, RunStores>()(
  "@daive/core/server/runs/RunStoreReads",
) {}
