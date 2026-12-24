import { Schema } from "effect"
import { type Launchable, Subject } from "../actions/Action.ts"
import type { RunStatus } from "../runs/Run.ts"
import {
  type TargetKindInfo,
  TargetRef,
  type TargetSnapshot,
  targetKey,
} from "../targets/Target.ts"
import { Issue } from "../values/Issue.ts"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { LabelledRef, Value } from "../values/Value.ts"
import {
  type Checkout,
  type Placement,
  PlannedPlacement,
  type WorkspacePlacement,
} from "../workspaces/Placement.ts"
import { type Workspace, WorkspaceId } from "../workspaces/Workspace.ts"

/**
 * What a launch of mine starts again from (the workflows' bench): kept steps of finished runs serve
 * again instead of running. Accepted from me alone (`LaunchedBy.Me`); every run it names must exist,
 * be ended, be of the same workspace and still have its folder, else `LaunchRefused` says
 * `reuseGone`. The run keeps it in its `request`, so that its body reads it, after a restart too.
 */
export const Reuse = Schema.Struct({
  /** Whose kept steps may serve again (`RunScope.steps.of`). */
  run: Schema.NullOr(Schema.String),
  /** Step key -> a finished run that stands for it. The first one's folder is where it runs. */
  adopt: Schema.Record(Schema.String, Schema.String),
  /** The last step to run. */
  until: Schema.NullOr(Schema.String),
  /** Each `each` runs its first n items only. */
  items: Schema.NullOr(Schema.Int),
})
export type Reuse = typeof Reuse.Type

/** Every run `reuse` names, each once: its `run`, then those it adopts. */
export const reusedRunsOf = (reuse: Reuse): ReadonlyArray<string> => [
  ...new Set([...(reuse.run === null ? [] : [reuse.run]), ...Object.values(reuse.adopt)]),
]

/** The run whose folder a launch with `reuse` runs in: the first it adopts; `null` for none. */
export const adoptedRunOf = (reuse: Reuse | null | undefined): string | null =>
  reuse == null ? null : (Object.values(reuse.adopt)[0] ?? null)

/**
 * The place of an adopted run, for `PlanInput.adopted`: its folder as one that exists (`Existing`,
 * no new worktree), or the main folder of its workspace. Pure.
 */
export const adoptedPlaceOf = (placement: WorkspacePlacement): Placement => ({
  workspace: placement.workspace,
  checkout:
    placement.checkout._tag === "Main"
      ? placement.checkout
      : { _tag: "Existing", branch: placement.checkout.branch, path: placement.path },
})

/**
 * Why a page launches an action to show what it gives: it opens, or it is read again (`refresh`);
 * `force`: without what the action kept from before. It tells the action's body
 * (`RunScope.run.request.reading`), and authorizes nothing.
 */
export const PageReading = Schema.Struct({
  reason: Schema.Literals(["open", "refresh"]),
  force: Schema.Boolean,
})
export type PageReading = typeof PageReading.Type

/**
 * What the person confirmed. The server rebuilds everything else (target values, reads,
 * placement) and checks `seen`.
 */
export const LaunchRequest = Schema.Struct({
  subject: Subject,
  /**
   * By role. No target only for an action that takes none (`needsNoTarget`): for any other, the
   * dialog asks for one first.
   */
  targets: Schema.Record(Schema.String, Schema.Array(TargetRef)),
  /** Only what the person typed or picked. Never a secret (there is no secret input type). */
  inputs: Schema.Record(Schema.String, Value),
  /** The workspace the person picked, when the plan asked (`Need.Workspace`); else `null`. */
  workspace: Schema.NullOr(WorkspaceId),
  /** Fingerprint of what the dialog showed: the server refuses when what would run differs. */
  seen: Schema.String,
  /**
   * The session it is launched from: `Here` is its folder (`PlanInput.here`), its workspace the
   * default. Absent: launched from nowhere.
   */
  session: Schema.optionalKey(Schema.String),
  /**
   * A dry run (`Grant.shadow`): its writes through Daive are held and shown, never sent. Refused
   * for an action whose kind does not say it can (`ActionKindInfo.dryRuns`).
   */
  shadow: Schema.optionalKey(Schema.Literal(true)),
  /** Start again from kept steps (`Reuse`); absent or `null`: from nothing. Mine alone. */
  reuse: Schema.optionalKey(Schema.NullOr(Reuse)),
  /** A page launches it for its data (`PageReading`); absent: anything else launches it. */
  reading: Schema.optionalKey(PageReading),
})
export type LaunchRequest = typeof LaunchRequest.Type

/**
 * Who started a run: it tells, and authorizes nothing (what a run may do is its `Grant`). Set by
 * the server, never sent by the web.
 * - `Me`: the person, from a launch dialog.
 * - `Run`: a step of another run: `step` names it (`agent#1`, a name of the kind's own).
 * - `Trigger`: a plugin launched it alone (`Triggers` facet): `trigger` is `<plugin>/<id>`.
 * - `Rule`: the firing engine launched it for a rule.
 * - `Session`: launched from a session, after my yes (Claude's card, or my own launch from it), or by
 *   a tool a plugin gives the session (`tool`).
 */
export const LaunchedBy = Schema.TaggedUnion({
  Me: {},
  Run: { run: Schema.String, step: Schema.String },
  Trigger: { trigger: Schema.String },
  /**
   * A rule, fired by the engine on the event `event`: `rule` is `<owner>/<id>`. `depth`: how many
   * rules led to it, this one included. Only the engine launches so.
   */
  Rule: {
    rule: Schema.String,
    event: Schema.String,
    depth: Schema.Number,
    /** I gave this firing my go-ahead myself: the rule asks first, or a guardrail held it for me. */
    released: Schema.optionalKey(Schema.Boolean),
    /**
     * The rule's name as it was when it fired: how what the run shows says who started it. Runs
     * kept without it are named by `rule`.
     */
    name: Schema.optionalKey(Schema.String),
    /** The rule starts at a time (`RuleSpec.schedule`): this run came of one of its due times. */
    scheduled: Schema.optionalKey(Schema.Literal(true)),
    /** The rule was quiet when it fired (`RuleSpec.quiet`): this run, ended well, tells nothing. */
    quiet: Schema.optionalKey(Schema.Literal(true)),
  },
  /**
   * From the session `session`, after my yes: `by: "claude"`, Claude proposed it and I said yes on
   * its card (`toolUse`, the call of that card); `by: "me"`, I opened the launch dialog from it
   * (`toolUse: null`). With `tool`, no card asked me: Claude called that tool of a plugin
   * (`<plugin>.<name>`), which launched it to answer the call `toolUse` (`SessionCall.launch`).
   */
  Session: {
    session: Schema.String,
    toolUse: Schema.NullOr(Schema.String),
    by: Schema.Literals(["claude", "me"]),
    tool: Schema.optionalKey(Schema.String),
  },
})
export type LaunchedBy = typeof LaunchedBy.Type

/** Why a plan cannot launch yet: typed, never parsed strings. The server sends the same in `LaunchRefused`. */
export const Need = Schema.TaggedUnion({
  /** The definition has problems. */
  Issues: { issues: Schema.Array(Issue) },
  /**
   * Not launchable on this kind, or not in the target's workspace: the menu hides it. `only`: the
   * names of the workspaces it is restricted to (`ActionDef.workspaces`), when that is why.
   */
  NotOffered: { kind: Schema.String, only: Schema.optionalKey(Schema.Array(Schema.String)) },
  /** A target of `kind` is needed for `role`. The dialog offers a picker only for `workspace`; other kinds mean "launch it from a <kind>". */
  Target: { role: Schema.String, kind: Schema.String },
  /** The server could not read a target again. */
  TargetGone: { target: TargetRef, reason: Text },
  /** More targets than the role takes: a launch is on one target. */
  TooMany: { role: Schema.String, max: Schema.Number },
  /** The person picks the workspace. */
  Workspace: { options: Schema.Array(WorkspaceId), linked: Schema.Array(WorkspaceId) },
  /** No workspace can hold it: the kind's reason, or the core's (`core.launch.workspaceUnavailable`). */
  NoWorkspace: { reason: Text },
  /** The checkout cannot be planned: not a git workspace, no branch, no name. */
  Checkout: { reason: Text },
  /** The input is missing (`issue: null`) or its value is wrong. */
  Input: { name: Schema.String, issue: Schema.NullOr(Issue) },
  /** The input waits for a read. */
  Reading: { name: Schema.String },
  /** Server only: what would run differs from what the dialog showed. Review it again. */
  Changed: {},
  /**
   * The definition is `exclusive` and `run`, of the same subject and not ended, holds `target`, the
   * target the launch would use: "Already running on team/api!42", with a link.
   */
  Busy: { run: Schema.String, target: LabelledRef },
})
export type Need = typeof Need.Type

/** What the dialog (or the server at start) must read before the plan is complete. */
export const ReadRequest = Schema.TaggedUnion({
  /** A lazy field of a target. */
  Field: { target: TargetRef, field: Schema.String },
})
export type ReadRequest = typeof ReadRequest.Type

export const ReadState = Schema.TaggedUnion({
  Pending: {},
  Done: { value: Value },
  /** Why, e.g. "The forge did not answer in 15 s". The input then stays to type. */
  Failed: { reason: Text },
})
export type ReadState = typeof ReadState.Type

/** `f:<targetKey>:<field>`: the key of a read in `PlanInput.reads`. */
export const readKeyOf = (request: ReadRequest): string =>
  `f:${targetKey(request.target)}:${request.field}`

/** Where an input's value came from. */
export const InputSourceTag = Schema.Literals([
  "typed",
  "target",
  "workspace",
  "value",
  "default",
  "none",
])
export type InputSourceTag = typeof InputSourceTag.Type

/**
 * One input as the dialog shows it.
 * - `ready`: has a valid value. `reading`: waits for a read (or for the workspace).
 * - `missing`: required, no value. `empty`: optional, no value.
 * - `invalid`: the value fails its type.
 */
export const PlannedInput = Schema.Struct({
  name: Schema.String,
  value: Value,
  source: InputSourceTag,
  state: Schema.Literals(["ready", "reading", "missing", "empty", "invalid"]),
  trust: Trust,
  /** e.g. why a read failed: "could not read the failed jobs: stays to type". */
  note: Schema.NullOr(Text),
})
export type PlannedInput = typeof PlannedInput.Type

/** What the planner says of a launch: what the dialog shows, and the request once nothing is needed. */
export const LaunchPlan = Schema.Struct({
  /** The binding used, by its role (the default one without a target); `null` when not offered. */
  role: Schema.NullOr(Schema.String),
  inputs: Schema.Array(PlannedInput),
  placement: Schema.NullOr(PlannedPlacement),
  /** In display order (`orderNeeds`). Empty iff `request` is not `null`. */
  needs: Schema.Array(Need),
  /** What the caller must read now (not already in `PlanInput.reads`). */
  reads: Schema.Array(ReadRequest),
  /** An input's value comes from a field of trust `outside`. The dialog says "Reads outside text". */
  readsOutside: Schema.Boolean,
  /** `null` while the placement or a non-typed value is unknown. */
  seen: Schema.NullOr(Schema.String),
  request: Schema.NullOr(LaunchRequest),
})
export type LaunchPlan = typeof LaunchPlan.Type

/** What the person chose in the dialog. */
export interface Choices {
  readonly inputs: Readonly<Record<string, Value>>
  readonly workspace: string | null
}

/** Nothing chosen yet: what menus plan with. */
export const NO_CHOICES: Choices = { inputs: {}, workspace: null }

/** Everything `plan` reads. */
export interface PlanInput {
  readonly launchable: Launchable
  /** The target it is launched on; `[]` when launched from nowhere. */
  readonly targets: ReadonlyArray<TargetSnapshot>
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly workspaces: ReadonlyArray<Workspace>
  /** By `readKeyOf`. */
  readonly reads: Readonly<Record<string, ReadState>>
  readonly choices: Choices
  /**
   * Runs not ended (the others do not count), for `Launchable.exclusive`: a launch on a target one
   * of them of the same subject holds says `Need.Busy`. The server gives a step's ancestors alone,
   * a root's none: another family's run on the target makes it wait in the queue instead. Left out:
   * nothing is busy.
   */
  readonly runs?: ReadonlyArray<PlanRun>
  /**
   * The place of the session it is launched from, for `Here`: its worktree as `Existing`, else
   * `Main`, in its workspace (`hereOf`). Set from `LaunchRequest.session`; absent: from nowhere.
   */
  readonly here?: { readonly workspace: WorkspaceId; readonly checkout: Checkout }
  /**
   * The place of the run a launch with `reuse` adopts (`adoptedPlaceOf`): where it runs, whatever
   * its action's placement says, when it is of the planned workspace. Absent: it adopts none.
   */
  readonly adopted?: Placement
}

/** What the planner reads of a run (a `RunSummary` is one). */
export interface PlanRun {
  readonly id: string
  readonly subject: Subject
  readonly status: RunStatus
  readonly targets: Readonly<Record<string, ReadonlyArray<LabelledRef>>>
}

/** `Launch` says no: the needs left, and one sentence for the dialog's banner. */
export class LaunchRefused extends Schema.TaggedError<LaunchRefused>()("LaunchRefused", {
  needs: Schema.Array(Need),
  /** One sentence for the dialog's banner; the needs say the rest. */
  message: Text,
}) {}
