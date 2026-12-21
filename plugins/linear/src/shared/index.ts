import { Refused } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { EVENTS, NOTICES } from "./events.ts"
import { IgnoredGap } from "./gaps.ts"
import {
  ChangeResult,
  IssueChange,
  IssueDetail,
  IssueItem,
  IssuesPage,
  IssuesQuery,
  IssueView,
  LinearState,
  NewIssue,
  TeamValues,
} from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { LINEAR_STORE } from "./store.ts"

export * from "./complexity.ts"
export * from "./drift.ts"
export * from "./events.ts"
export * from "./filter.ts"
export * from "./gaps.ts"
export * from "./model.ts"
export * from "./reference.ts"
export * from "./settings.ts"
export * from "./stages.ts"
export * from "./steps.ts"
export * from "./store.ts"

/**
 * The RPCs of the Linear plugin, served on its own socket. My views are files of the project. My
 * own writes to Linear (`ApplyIssueChanges`, `AddIssueComment`, `CreateIssue`) leave at once, through
 * the plugin's one door, which refuses them while writing is off. `List…` only reads. The one
 * error, when a call is refused, is `Refused`.
 */
export class LinearRpcs extends RpcGroup.make(
  /** Whether Linear is set up, who I am there, and how the copy goes: on every change. */
  Rpc.make("WatchLinear", { success: LinearState, stream: true }),
  /**
   * The issues of a view (`mine`, `all` that the copy holds, or one of mine) that pass `filter`, 500
   * at most, and how many match: on every change of the copy, of the views and of the Linear views
   * they follow. Refused when the view is not one, or the filter does not read.
   */
  Rpc.make("WatchIssues", {
    payload: IssuesQuery.fields,
    success: IssuesPage,
    error: Refused,
    stream: true,
  }),
  /** Makes a view of mine (`id` null), or changes one: a file of the project's `linear/views/`. */
  Rpc.make("SaveIssueView", {
    payload: { id: Schema.NullOr(Schema.String), name: Schema.String, filter: Schema.String },
    success: IssueView,
    error: Refused,
  }),
  /** Removes a view of mine: its file leaves the folder. */
  Rpc.make("RemoveIssueView", { payload: { id: Schema.String }, error: Refused }),
  /**
   * The page of an issue, by its key (`ENG-7`): from the copy, else read from Linear and then kept
   * read while the page is open (the source `opened`, 50 at most, closed after a day unwatched);
   * its comments read at once, then every minute while it is watched. Refused when Linear has no
   * such issue this key can see, or cannot be reached for one the copy does not hold.
   */
  Rpc.make("WatchIssue", {
    payload: { key: Schema.String },
    success: IssueDetail,
    error: Refused,
    stream: true,
  }),
  /** What a team offers its issues, from the copy: states, labels, members, projects, cycles. */
  Rpc.make("ListTeamValues", {
    payload: { team: Schema.String },
    success: TeamValues,
    error: Refused,
  }),
  /**
   * My changes of issues (state, assignee, priority, labels, a link), 50 at most, each through the
   * gate: its end, in order. `moved` when Linear says otherwise than what I had in front of me
   * (nothing is sent then). Refused as a whole while writing is off.
   */
  Rpc.make("ApplyIssueChanges", {
    payload: { changes: Schema.Array(IssueChange) },
    success: Schema.Array(ChangeResult),
    error: Refused,
  }),
  /** My comment on an issue, as I wrote it. */
  Rpc.make("AddIssueComment", {
    payload: { id: Schema.String, body: Schema.String },
    error: Refused,
  }),
  /**
   * A folder rule of mine: the issues `filter` keeps start in a folder of `repository` (a host and
   * a path, `git.example.com/acme/web`). A file of the project's `linear/folders/`; a rule of the
   * same filter is changed.
   */
  Rpc.make("SaveFolderRule", {
    payload: { filter: Schema.String, repository: Schema.String },
    error: Refused,
  }),
  /**
   * Takes away what changed in Linear under an agent on these issues (by id): I dismissed it, or I
   * told the session.
   */
  Rpc.make("DismissDrift", { payload: { ids: Schema.Array(Schema.String) } }),
  /**
   * The issues where Linear is behind what Daive sees (their `gap` set, those I ignored left out):
   * at once, then on every change.
   */
  Rpc.make("WatchBehind", { success: Schema.Array(IssueItem), stream: true }),
  /**
   * Silences these gaps, each as long as it stays the same (the same kind, to the same state or
   * address): kept in `ignored.json` of the plugin's data.
   */
  Rpc.make("IgnoreGaps", {
    payload: {
      items: Schema.Array(IgnoredGap),
    },
  }),
  /** A new issue of mine: its key. */
  Rpc.make("CreateIssue", {
    payload: NewIssue.fields,
    success: Schema.Struct({ key: Schema.String }),
    error: Refused,
  }),
) {}

/**
 * The Linear plugin, declared once: its RPCs, its settings, its store, the events it records and
 * the notices it tells, which every side and the tests take by reference
 * (`LinearPlugin.settings.apiKey`, `LinearPlugin.events.issue.assigned`).
 */
export const LinearPlugin = definePlugin("linear", {
  rpcs: LinearRpcs,
  settings: SETTINGS,
  store: LINEAR_STORE,
  events: EVENTS,
  notices: NOTICES,
})
