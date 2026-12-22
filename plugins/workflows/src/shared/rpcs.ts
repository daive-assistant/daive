import {
  DraftId,
  DraftSummary,
  Issue,
  LaunchRequest,
  ProjectVariable,
  Refused,
} from "@daive/sdk/contracts"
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
  /** The variables of the project it uses, as they were when the run began; absent: none. */
  variables: Schema.optionalKey(Schema.Array(ProjectVariable)),
})
export type RunWorkflow = typeof RunWorkflow.Type

/**
 * What a bench keeps of its last try (`traces/<id>.json` of the plugin's data, beside its draft,
 * never in git): how it was launched, the run whose kept steps the next try starts again from,
 * the finished runs it adopts by step, and how many items each `each` tries.
 */
export const Trace = Schema.Struct({
  version: Schema.Literal(1),
  request: Schema.NullOr(LaunchRequest),
  run: Schema.NullOr(Schema.String),
  adopt: Schema.Record(Schema.String, Schema.String),
  items: Schema.NullOr(Schema.Int),
})
export type Trace = typeof Trace.Type

/**
 * What the next try does with a step, and why (`fatesOf`): `kept`, the same as the last try
 * (`same`); or it `runs`, because it changed, its action changed, a step before it runs
 * (`after`), it failed last time, or it never ran (or cannot be kept: a read, a question, a wait).
 */
export const Fate = Schema.Struct({
  fate: Schema.Literals(["kept", "runs"]),
  why: Schema.Literals(["same", "changed", "actionChanged", "after", "failed", "never"]),
})
export type Fate = typeof Fate.Type

/**
 * The bench as its page follows it: the draft (`entry`, its `draft` the bench's id; `of`, the
 * workflow it edits, `null` for a new one), its last try, what the next try does with each step
 * (`fates`, by step id) and what a whole try would cost (`estimateUsd`, `null` when too few runs
 * tell it). `Gone` once it is kept (`savedAs`) or thrown away (`null`).
 */
export const BenchState = Schema.TaggedUnion({
  Bench: {
    id: Schema.String,
    of: Schema.NullOr(Schema.String),
    entry: WorkflowEntry,
    trace: Trace,
    fates: Schema.Record(Schema.String, Fate),
    estimateUsd: Schema.NullOr(Schema.Number),
  },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type BenchState = typeof BenchState.Type

/**
 * What a bench starts from: nothing (« New »), a workflow of mine (its draft, the one already open
 * if any), a run I did (adopted: nothing is run again), a template, or a copy of a workflow.
 */
export const From = Schema.TaggedUnion({
  Nothing: {},
  Workflow: { name: Schema.String },
  Run: { run: Schema.String },
  Template: { id: Schema.String },
  Copy: { name: Schema.String },
})
export type From = typeof From.Type

/** An input of a step that the workflow asks each time it is launched (`KeepBench.ask`). */
export const AskEachTime = Schema.Struct({ step: Schema.String, input: Schema.String })
export type AskEachTime = typeof AskEachTime.Type

/** What the workflows' pages ask the plugin's server side. */
export class WorkflowRpcs extends RpcGroup.make(
  /** Every workflow, by name, at once and then on every change (a file, the catalog, a run ended). */
  Rpc.make("WatchWorkflows", { success: Schema.Array(WorkflowEntry), stream: true }),
  /** Removes `<name>.json` from the project: refused when there is none. */
  Rpc.make("DeleteWorkflow", { payload: { name: Schema.String }, error: Refused }),
  /** The drafts of the bench not kept yet, the latest first, at once and on every change. */
  Rpc.make("WatchBenches", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * The one door to the bench: gives the draft already open on `from` when there is one (a
   * workflow's), else makes the draft `id` (made by the web, `newDraftId`: asked twice, one draft).
   */
  Rpc.make("OpenBench", {
    payload: { id: DraftId, from: From },
    success: Schema.Struct({ id: Schema.String }),
    error: Refused,
  }),
  /** The bench `id`, at once and on every change of its draft, its last try or the catalog. */
  Rpc.make("WatchBench", {
    payload: { id: Schema.String },
    success: BenchState,
    error: Refused,
    stream: true,
  }),
  /**
   * Writes the bench's document. `base`: the digest of the draft the page read, refused when the
   * file says something else now (Claude wrote); `null` writes over it. Its new digest and issues.
   */
  Rpc.make("WriteBench", {
    payload: { id: Schema.String, document: WorkflowDocument, base: Schema.NullOr(Schema.String) },
    success: Schema.Struct({ digest: Schema.String, issues: Schema.Array(Issue) }),
    error: Refused,
  }),
  /**
   * Keeps the bench as the workflow `name` (`<project>/workflows/<name>.json`), labelled `label`,
   * the inputs `ask` asked each time it is launched; the draft goes. My save approves the writes it
   * allows: with any, it is refused while Claude is in a turn in the draft.
   */
  Rpc.make("KeepBench", {
    payload: {
      id: Schema.String,
      name: Schema.String,
      label: Schema.String,
      ask: Schema.Array(AskEachTime),
    },
    success: WorkflowEntry,
    error: Refused,
  }),
  /**
   * The workflows whose allowed writes I approved on this machine, by name: the digest of the
   * document as I approved it (`documentDigest`). At once, and after each approval.
   */
  Rpc.make("WatchApprovals", {
    success: Schema.Record(Schema.String, Schema.String),
    stream: true,
  }),
  /**
   * Approves the writes the workflow `name` allows, as the page shows it: refused when its file is
   * no longer the document of digest `digest`.
   */
  Rpc.make("ApproveWrites", {
    payload: { name: Schema.String, digest: Schema.String },
    error: Refused,
  }),
  /** Throws the bench's draft away, and its trace. */
  Rpc.make("DiscardBench", { payload: { id: Schema.String }, error: Refused }),
  /**
   * Opens Claude beside the bench of the draft `draft`, writing its `workflow.json` itself: the
   * latest conversation still held about it, or a new one (`fresh`). `title`: its name, in the
   * person's words. Refused without a draft: Claude writes in one, never in the project.
   */
  Rpc.make("OpenAuthor", {
    payload: {
      draft: Schema.NullOr(Schema.String),
      fresh: Schema.optionalKey(Schema.Boolean),
      title: Schema.optionalKey(Schema.String),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** The frozen copy a run of a workflow runs: refused for a run that has none. */
  Rpc.make("ReadRunWorkflow", {
    payload: { run: Schema.String },
    success: RunWorkflow,
    error: Refused,
  }),
) {}
