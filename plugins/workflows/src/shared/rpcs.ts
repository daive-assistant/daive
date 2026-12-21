import { Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { WorkflowDocument } from "./document.ts"

/**
 * A workflow as the plugin holds it: its file, and its document when the file reads as one. A file
 * that does not is listed too, with why, so that a hand edit gone wrong shows where it is; it is
 * never launched.
 */
export const WorkflowEntry = Schema.Struct({
  /** The file's name without `.json`: the workflow's key. */
  name: Schema.String,
  /** `null` when the file is not a workflow (its issue says why). */
  document: Schema.NullOr(WorkflowDocument),
  /** `issuesOf` of the document, a `cycle` through other workflows, or the file's own problem. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read. */
  digest: Schema.String,
  /** The file on disk (`<project>/workflows/<name>.json`). */
  file: Schema.String,
  /** Epoch milliseconds of its last change on disk. */
  updatedAt: Schema.Number,
  /** The draft open on it, if any (the bench). */
  draft: Schema.NullOr(Schema.String),
  /** What its last ended run cost, as Claude Code estimates it. */
  lastCostUsd: Schema.NullOr(Schema.Number),
})
export type WorkflowEntry = typeof WorkflowEntry.Type

/**
 * The frozen copy of the workflow a run runs (`runs/<run>.json` of the plugin's data): what it was
 * when the run began, whatever its file became since.
 */
export const RunWorkflow = Schema.Struct({
  /** The workflow's name; `null` for a draft's run. */
  name: Schema.NullOr(Schema.String),
  document: WorkflowDocument,
  /** The bench it was tried from, if any. */
  bench: Schema.NullOr(Schema.String),
})
export type RunWorkflow = typeof RunWorkflow.Type

/** What the workflows' pages ask the plugin's server side. */
export class WorkflowRpcs extends RpcGroup.make(
  /** Every workflow, by name, at once and then on every change (a file, the catalog, a run ended). */
  Rpc.make("WatchWorkflows", { success: Schema.Array(WorkflowEntry), stream: true }),
  /** Removes `<name>.json` from the project: refused when there is none. */
  Rpc.make("DeleteWorkflow", { payload: { name: Schema.String }, error: Refused }),
  /** The frozen copy a run of a workflow runs: refused for a run that has none. */
  Rpc.make("ReadRunWorkflow", {
    payload: { run: Schema.String },
    success: RunWorkflow,
    error: Refused,
  }),
) {}
