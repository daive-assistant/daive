import { Schema } from "effect"
import { EventKind } from "../events/Event.ts"
import { FilterInfo } from "../filters/draft.ts"
import { TargetSessionPolicy } from "../sessions/PermissionMode.ts"
import { EntityRef, entityKey, parseEntityKey } from "../store/Entity.ts"
import { FieldType } from "../values/FieldType.ts"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { Value } from "../values/Value.ts"
import { WorkspaceChoice } from "../workspaces/Placement.ts"
import { TargetsMessages } from "./messages.ts"

/**
 * A target kind by its whole name: `workspace`, `worktree` (the core's), `forge.merge_request` (a
 * plugin's, `<plugin>.<kind>`). A plugin names its kind by its local name (`merge_request`); the
 * core prefixes it where it leaves the plugin, as it does for the kinds of its store.
 */
export const TargetKindName = Schema.String.check(
  Schema.isPattern(/^([a-z][a-z0-9-]*\.)?[a-z][a-z0-9_]*$/),
)

/**
 * A target, by an id that is stable at its source (the forge's global id, never `team/api!42`).
 * A target is an entity: the target of a kind a plugin keeps in its store is the row itself, so
 * that an event, a notice and a launch name one thing the same way.
 */
export const TargetRef = EntityRef
export type TargetRef = EntityRef

/** `<kind>:<id>`: the key of a target in maps and reads. */
export const targetKey = entityKey

/** The inverse of `targetKey`: split on the first `:` (a kind has none; an id may). */
export const parseTargetKey = parseEntityKey

/** What the web knows of a field of a kind. */
export const FieldInfo = Schema.Struct({
  name: Schema.String,
  type: FieldType,
  label: Text,
  /** What the field holds, in English: read by the editors and the models. */
  description: Schema.String,
  trust: Trust,
  /** Read on demand, only when a chosen action maps it. */
  lazy: Schema.Boolean,
  /** One of `BUILTIN_FIELDS`, which every kind has. */
  builtin: Schema.Boolean,
})
export type FieldInfo = typeof FieldInfo.Type

/**
 * What a stage means to other kinds linked to it, which never read its id: `open`, the work is
 * under review; `readyToMerge`, it can be merged (and is open too).
 */
export const StageTrait = Schema.Literals(["open", "readyToMerge"])
export type StageTrait = typeof StageTrait.Type

/**
 * Where a target stands in its own life, for recommendations and lists. The first of a kind is
 * the most urgent. A stage is read from the target's source by the kind on the server; it never
 * encodes what Daive does: no stage says "an agent runs" or "waits for me" (that is the activity,
 * `runs/activity.ts`), and a kind never reads runs or sessions to say its stages.
 */
export const StageInfo = Schema.Struct({
  id: Schema.String,
  label: Text,
  /** The rule in plain words, e.g. "Pipeline failed on its last commit". */
  rule: Text,
  tone: Schema.Literals(["ok", "warn", "danger", "neutral"]),
  /** What it means to other kinds linked to it (`StageTrait`). */
  trait: Schema.optionalKey(StageTrait),
  /** The list frame's empty state for this stage ("No merge request ready to merge."). */
  empty: Schema.optionalKey(Text),
  /**
   * A block rather than a place in its life: it holds a target back whatever its stage (a conflict,
   * a failed pipeline), several at once. The list frame offers it as a filter of the stage, not as
   * a tab, so that the tabs of a view add up to its total.
   */
  block: Schema.optionalKey(Schema.Boolean),
})
export type StageInfo = typeof StageInfo.Type

/**
 * A named list of targets of this kind that a plugin offers: its fixed views, and those the
 * person added (`custom`). The plugin says which views exist and serves their rows (`ViewPage`);
 * the core's list frame gives everything around the rows.
 */
export const ViewInfo = Schema.Struct({
  /** Unique in its kind: `mine`, `toReview`. */
  id: Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]{0,39}$/)),
  label: Text,
  /** The stages shown as tabs in this view, in order. */
  stages: Schema.Array(Schema.String),
  /** Added by the person, with a filter of the plugin's own: editable, removable. */
  custom: Schema.optionalKey(Schema.Boolean),
})
export type ViewInfo = typeof ViewInfo.Type

/** One group of targets of a kind, as its plugin offers it: a project, a repository. */
export const TargetGroup = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  /** What it is, when it is not what `TargetGroups.label` names ("View in Linear"). */
  as: Schema.optionalKey(Text),
  /** What I should know before I follow it ("Only the issues Daive copies count"). */
  note: Schema.optionalKey(Text),
})
export type TargetGroup = typeof TargetGroup.Type

/**
 * What the targets of a kind are gathered by, for a space of the Focus mode to follow one whole:
 * `label` names one ("Project"), `plural` several, `items` are those there are now.
 */
export const TargetGroups = Schema.Struct({
  label: Text,
  plural: Text,
  items: Schema.Array(TargetGroup),
})
export type TargetGroups = typeof TargetGroups.Type

/** What the web knows of a kind of target. */
export const TargetKindInfo = Schema.Struct({
  kind: Schema.String,
  /** `core`, or the id of the plugin that registered it. */
  plugin: Schema.String,
  label: Text,
  plural: Text,
  /**
   * What a model calls a target of the kind, in English ("merge request"): the first message of a
   * session launched on one names it so. Absent: the kind's id.
   */
  modelName: Schema.optionalKey(Schema.String),
  /** The built-in fields first, then the kind's own, in its order. */
  fields: Schema.Array(FieldInfo),
  stages: Schema.Array(StageInfo),
  /** It names a git branch: actions placed on the target's branch are offered. */
  hasBranch: Schema.Boolean,
  /** It turns a reference or a URL into a target (palette, "Open by reference"). */
  parses: Schema.Boolean,
  /**
   * What happens to its targets: the kinds of event its plugin declares about this kind of entity.
   * A target kind declares no event of its own.
   */
  events: Schema.Array(EventKind),
  views: Schema.Array(ViewInfo),
  /**
   * The filters the person made on it, in their order; absent when its plugin offers none, empty
   * while the person made none. A binding's `recommendWhen` names them: the action is then the next
   * step of the targets that pass one, wherever they show.
   */
  filters: Schema.optionalKey(Schema.Array(FilterInfo)),
  /** What its targets are gathered by; absent when its plugin offers none. */
  groups: Schema.optionalKey(TargetGroups),
  /** What a session opened on one of them may use. */
  session: Schema.optionalKey(TargetSessionPolicy),
})
export type TargetKindInfo = typeof TargetKindInfo.Type

/**
 * What a session opened on targets of the kinds `used` may use: the session policies of their
 * kinds together. Every deny rule counts; the Daive tools are those every policy that names some
 * allows; the modes, those every policy that names some allows. `null` when no kind has a policy.
 */
export const sessionPolicyOf = (
  kinds: ReadonlyArray<TargetKindInfo>,
  used: ReadonlyArray<string>,
): TargetSessionPolicy | null => {
  const policies = kinds.flatMap((info) =>
    used.includes(info.kind) && info.session !== undefined ? [info.session] : [],
  )
  if (policies.length === 0) return null
  const both = <A>(lists: ReadonlyArray<ReadonlyArray<A> | undefined>) => {
    const given = lists.filter((list): list is ReadonlyArray<A> => list !== undefined)
    const [first, ...rest] = given
    return first === undefined
      ? undefined
      : first.filter((one) => rest.every((list) => list.includes(one)))
  }
  const disallowed = [...new Set(policies.flatMap((policy) => policy.disallowedTools ?? []))]
  const daiveTools = both(policies.map((policy) => policy.daiveTools))
  const modes = both(policies.map((policy) => policy.modes))
  return {
    ...(disallowed.length === 0 ? {} : { disallowedTools: disallowed }),
    ...(daiveTools === undefined ? {} : { daiveTools }),
    ...(modes === undefined ? {} : { modes }),
  }
}

/**
 * The five fields every kind has, computed from what the kind says of a target (its identity, its
 * branch). A kind may not declare a field with one of these names (registration dies). The target
 * itself is not a field: a source `{ from: "target" }` with no `field` gives its `LabelledRef`.
 */
export const BUILTIN_FIELDS = ["label", "title", "url", "name", "branch"] as const
export type BuiltinField = (typeof BUILTIN_FIELDS)[number]

export const isBuiltinField = (name: string): name is BuiltinField =>
  (BUILTIN_FIELDS as ReadonlyArray<string>).includes(name)

/**
 * The `FieldInfo` of the built-in fields of a kind whose titles are written with `titleTrust`
 * (the kind's own trust), in the order of `BUILTIN_FIELDS`.
 */
export const builtinFields = (titleTrust: Trust): ReadonlyArray<FieldInfo> => [
  {
    name: "label",
    type: "string",
    label: TargetsMessages.text("field.label"),
    description: "The reference shown to people, e.g. team/api!42.",
    trust: "own",
    lazy: false,
    builtin: true,
  },
  {
    name: "title",
    type: "string",
    label: TargetsMessages.text("field.title"),
    description: "Its title.",
    trust: titleTrust,
    lazy: false,
    builtin: true,
  },
  {
    name: "url",
    type: "url",
    label: TargetsMessages.text("field.url"),
    description: "Its page at its source, or null.",
    trust: "own",
    lazy: false,
    builtin: true,
  },
  {
    name: "name",
    type: "string",
    label: TargetsMessages.text("field.name"),
    description:
      "The default name for sessions, worktrees and branches, from a key, never a title (a source branch, an issue's identifier).",
    trust: "own",
    lazy: false,
    builtin: true,
  },
  {
    name: "branch",
    type: "branch",
    label: TargetsMessages.text("field.branch"),
    description: "The git branch it names, or null.",
    trust: "team",
    lazy: false,
    builtin: true,
  },
]

/** Enough to show a target in a list, a chip or "what ran here". */
export const TargetSummary = Schema.Struct({
  ref: TargetRef,
  label: Schema.String,
  title: Schema.String,
  url: Schema.NullOr(Schema.String),
  /** Its page in Daive, a route, or `null`. */
  href: Schema.NullOr(Schema.String),
  /** Its stages now, most urgent first. */
  stages: Schema.Array(Schema.String),
  /** The views of its kind it is in now (`ViewInfo.id`), when its kind says. */
  views: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The filters of its kind it passes now (`FilterInfo.id`), when its kind says. */
  filters: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The groups of its kind it is in now (`TargetGroup.id`), when its kind says. */
  groups: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Who has it, as its source names them (an author, an assignee); absent for nobody. */
  who: Schema.optionalKey(Schema.String),
})
export type TargetSummary = typeof TargetSummary.Type

/**
 * What the planner needs of a target (a "row"). Built on the server only, which is the only place
 * values are made. A plugin's list RPC may embed snapshots so that the launch dialog opens without
 * a round trip; otherwise the dialog asks `ListTargets`.
 */
export const TargetSnapshot = Schema.Struct({
  ...TargetSummary.fields,
  name: Schema.String,
  branch: Schema.NullOr(Schema.String),
  /** The ref of the remote `branch` is fetched from, when it is no branch there. */
  branchRef: Schema.optionalKey(Schema.String),
  /** The cheap fields of the kind, by name. Lazy fields are absent. */
  values: Schema.Record(Schema.String, Value),
  /**
   * Why a field has its value, by field name ("The branch of the issue that blocks it"): the
   * launch dialog says it under the input the field fills.
   */
  hints: Schema.optionalKey(Schema.Record(Schema.String, Text)),
  /**
   * Its text was written by people outside: every field of trust `team` reads as `outside` on it,
   * the title too. Never raises a trust.
   */
  outside: Schema.optionalKey(Schema.Boolean),
  /** Computed with the workspaces of the moment it was built. */
  workspace: WorkspaceChoice,
  readAt: Schema.Number,
})
export type TargetSnapshot = typeof TargetSnapshot.Type

/** The summary part of a snapshot. */
export const summaryOf = (snapshot: TargetSnapshot): TargetSummary => ({
  ref: snapshot.ref,
  label: snapshot.label,
  title: snapshot.title,
  url: snapshot.url,
  href: snapshot.href,
  stages: snapshot.stages,
  ...(snapshot.views === undefined ? {} : { views: snapshot.views }),
  ...(snapshot.filters === undefined ? {} : { filters: snapshot.filters }),
  ...(snapshot.groups === undefined ? {} : { groups: snapshot.groups }),
  ...(snapshot.who === undefined ? {} : { who: snapshot.who }),
})

/** The value of field `field` in `snapshot`: built-ins from its top-level fields, others from `values`. `undefined`: not in the snapshot (a lazy field). */
export const fieldValueOf = (snapshot: TargetSnapshot, field: string): Value | undefined => {
  switch (field) {
    case "label":
      return snapshot.label
    case "title":
      return snapshot.title
    case "url":
      return snapshot.url
    case "name":
      return snapshot.name
    case "branch":
      return snapshot.branch
    default:
      return Object.hasOwn(snapshot.values, field) ? snapshot.values[field] : undefined
  }
}

/**
 * The rows of one view, as a plugin serves them through its own RPC. One shape for every plugin,
 * so that the core's list frame counts, filters and caps them the same way.
 */
export const ViewPage = Schema.Struct({
  kind: Schema.String,
  view: Schema.String,
  /** Snapshots, so that menus and the launch dialog open without a round trip. */
  items: Schema.Array(TargetSnapshot),
  /** How many the source holds. `items.length < total` is shown ("500 of 812"), never a silent cut. `null`: unknown. */
  total: Schema.NullOr(Schema.Number),
  readAt: Schema.Number,
})
export type ViewPage = typeof ViewPage.Type

/** One kind's published targets linked `in` a workspace; `title` is the kind's `plural`. */
export const RelatedSection = Schema.Struct({
  kind: Schema.String,
  title: Text,
  targets: Schema.Array(TargetSummary),
})
export type RelatedSection = typeof RelatedSection.Type

/** The source has no such target any more. */
export class TargetMissing extends Schema.TaggedError<TargetMissing>()("TargetMissing", {
  ref: TargetRef,
  message: Text,
}) {}
/** The source did not answer. */
export class TargetUnreachable extends Schema.TaggedError<TargetUnreachable>()(
  "TargetUnreachable",
  { message: Text },
) {}
/** A lazy field could not be read. */
export class FieldReadFailed extends Schema.TaggedError<FieldReadFailed>()("FieldReadFailed", {
  message: Text,
}) {}
