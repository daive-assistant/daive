import { Layer } from "effect"
import { RunStoreReads } from "../runs/index.ts"
import { StoreReads } from "../store/index.ts"

/**
 * The stores as the body of a run reads them, given by the store's own reads by whole names. The
 * app wires it: the runs know nothing of the store.
 */
export const RunStoreReadsLive = Layer.effect(RunStoreReads, StoreReads)
