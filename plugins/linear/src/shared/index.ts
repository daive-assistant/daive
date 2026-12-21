import { Refused } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { IssuesPage, IssuesQuery, IssueView, LinearState } from "./model.ts"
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
 * views are files of the project. The one error, when a call is refused, is `Refused`.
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
