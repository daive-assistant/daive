import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ActionKindInfo, Launchable, type Subject, subjectKey } from "../actions/Action.ts"
import { OperationInfo, SessionToolInfo } from "../actions/Operation.ts"
import { EventKind } from "../events/Event.ts"
import { DeclaredStore } from "../store/Declared.ts"
import { Link } from "../targets/Link.ts"
import {
  RelatedSection,
  TargetKindInfo,
  TargetRef,
  TargetSnapshot,
  TargetSummary,
} from "../targets/Target.ts"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import { Value } from "../values/Value.ts"
import { ProjectVariable } from "../variables/ProjectVariable.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"
import { ReadRequest, ReadState } from "./Launch.ts"
import { NamedSchema } from "./NamedSchema.ts"

/** Everything the planner, the menus and the editors read of the catalog, in one snapshot. */
export const CatalogSnapshot = Schema.Struct({
  targetKinds: Schema.Array(TargetKindInfo),
  actionKinds: Schema.Array(ActionKindInfo),
  /** Every registered operation. */
  operations: Schema.Array(OperationInfo),
  /** Every registered function: what the code I write may call, never a session. */
  functions: Schema.Array(OperationInfo),
  /** The store of each loaded plugin that declares one: what the code I write may read. */
  stores: Schema.Array(DeclaredStore),
  /**
   * The plugins' own session tools that have a label or that an action may name; the operations'
   * tools are `operations`.
   */
  tools: Schema.Array(SessionToolInfo),
  /**
   * The schemas plugins registered, by whole names. `namedSchemasOf` gives them with those the
   * rest of the catalog already says (the values of a function, the fields of a kind).
   */
  schemas: Schema.Array(NamedSchema),
  /** The variables of the project without a problem, by name: what my scripts, agents and workflows read. */
  variables: Schema.Array(ProjectVariable),
  /** The events I wrote, by whole names (`custom.*`): what a step of a workflow may record. */
  events: Schema.optionalKey(Schema.Array(EventKind)),
  /** Every action, with its issues. */
  launchables: Schema.Array(Launchable),
  /**
   * The actions their kinds do not list (`ActionKind.unlisted`), with their issues: I alone launch
   * one, by its subject. Apart from `launchables`, so that nothing that offers actions shows them.
   */
  unlisted: Schema.Array(Launchable),
})
export type CatalogSnapshot = typeof CatalogSnapshot.Type

/**
 * The action `subject` of `catalog`, listed or not: what a launch or a run already named. `null`
 * when the catalog no longer has it.
 */
export const launchableIn = <A extends { readonly subject: Subject }>(
  catalog: { readonly launchables: ReadonlyArray<A>; readonly unlisted: ReadonlyArray<A> },
  subject: Subject,
): A | null => {
  const key = subjectKey(subject)
  const named = (one: A) => subjectKey(one.subject) === key
  return catalog.launchables.find(named) ?? catalog.unlisted.find(named) ?? null
}

export const TargetLookup = Schema.TaggedUnion({
  Found: { snapshot: TargetSnapshot },
  Gone: { ref: TargetRef, reason: Text },
})
export type TargetLookup = typeof TargetLookup.Type

/**
 * An item a relation points to (`{ target }`), as Daive holds it now: its reference (the name of the
 * schema and its key), its label, its page, and what it holds by field of that schema.
 */
export const RelationItem = Schema.Struct({
  target: TargetSummary,
  values: Schema.Record(Schema.String, Value),
})
export type RelationItem = typeof RelationItem.Type

/** How many items one search of a relation gives. */
export const RELATION_ITEMS = 50

export const ReadResult = Schema.Struct({ key: Schema.String, state: ReadState })
export type ReadResult = typeof ReadResult.Type

/** A link of a target, with its other end summarised ("Its workspace", "Produced by"). */
export const LinkedTarget = Schema.Struct({ link: Link, other: TargetSummary })
export type LinkedTarget = typeof LinkedTarget.Type

/**
 * The catalog, as the web reads it: what can be launched, on what, and the targets themselves.
 * Launching is the runs' job (`RunRpcs`), which depends on the catalog, not the reverse.
 */
export class CatalogRpcs extends RpcGroup.make(
  Rpc.make("WatchCatalog", { success: CatalogSnapshot, stream: true }),
  /** Snapshots of targets, read again from their sources (the dialog, the palette, a reference chip). */
  Rpc.make("ListTargets", {
    payload: { refs: Schema.Array(TargetRef) },
    success: Schema.Array(TargetLookup),
    error: Refused,
  }),
  /**
   * The snapshots of these targets, then again each time the snapshot of one changes (a pipeline
   * fails while I look): the next step and the actions follow the target.
   */
  Rpc.make("WatchTargets", {
    payload: { refs: Schema.Array(TargetRef) },
    success: Schema.Array(TargetLookup),
    error: Refused,
    stream: true,
  }),
  /** What every kind that parses makes of `text` (`team/api!42`, a URL). */
  Rpc.make("ListParsedTargets", {
    payload: { text: Schema.String },
    success: Schema.Array(TargetSummary),
    error: Refused,
  }),
  /**
   * The items a relation to `kind` (a kind of target, the name of a schema, `*` for any target) may
   * point to, those whose label, title or key holds the words of `search`, `RELATION_ITEMS` at most:
   * what Daive holds now, and what the kinds read of `search` itself (a URL).
   */
  Rpc.make("ListRelationItems", {
    payload: { kind: Schema.String, search: Schema.String },
    success: Schema.Array(TargetSummary),
  }),
  /** The items these relations point to, those Daive holds, then again each time one changes. */
  Rpc.make("WatchRelationItems", {
    payload: { refs: Schema.Array(TargetRef) },
    success: Schema.Array(RelationItem),
    stream: true,
  }),
  /** Performs a plan's reads: lazy fields. Each result is `Done` or `Failed`, never an RPC error. */
  Rpc.make("ListLaunchReads", {
    payload: { reads: Schema.Array(ReadRequest) },
    success: Schema.Array(ReadResult),
  }),
  /** The sections of a workspace page: published targets linked `in` it, one section per kind. */
  Rpc.make("WatchRelatedTargets", {
    payload: { workspace: WorkspaceId },
    success: Schema.Array(RelatedSection),
    error: Refused,
    stream: true,
  }),
  /** The links of a target, both directions, with the other end summarised. */
  Rpc.make("ListLinks", {
    payload: { target: TargetRef },
    success: Schema.Array(LinkedTarget),
    error: Refused,
  }),
) {}
