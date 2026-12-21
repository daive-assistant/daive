import { Refused } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  IssueDetail,
  IssuesPage,
  IssuesQuery,
  IssueView,
  LinearState,
  TeamValues,
} from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { LINEAR_STORE } from "./store.ts"

export * from "./complexity.ts"
export * from "./filter.ts"
export * from "./model.ts"
export * from "./reference.ts"
export * from "./settings.ts"
export * from "./stages.ts"
export * from "./store.ts"

/**
 * The RPCs of the Linear plugin, served on its own socket. Nothing here writes to Linear yet; my
 * views are files of the project. `List…` only reads. The one error, when a call is refused, is `Refused`.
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
) {}

/**
 * The Linear plugin, declared once: its RPCs, its settings and its store, which every side and the
 * tests take by reference (`LinearPlugin.settings.apiKey`).
 */
export const LinearPlugin = definePlugin("linear", {
  rpcs: LinearRpcs,
  settings: SETTINGS,
  store: LINEAR_STORE,
})
