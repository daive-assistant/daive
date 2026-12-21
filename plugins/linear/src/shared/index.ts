import { definePlugin } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { IssuesPage, LinearState } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { LINEAR_STORE } from "./store.ts"

export * from "./complexity.ts"
export * from "./model.ts"
export * from "./reference.ts"
export * from "./settings.ts"
export * from "./stages.ts"
export * from "./store.ts"

/**
 * The RPCs of the Linear plugin, served on its own socket. Nothing here writes to Linear yet: the
 * one error, when a call is refused, is `Refused`.
 */
export class LinearRpcs extends RpcGroup.make(
  /** Whether Linear is set up, who I am there, and how the copy goes: on every change. */
  Rpc.make("WatchLinear", { success: LinearState, stream: true }),
  /**
   * The issues of a view (`mine`, or `all` that the copy holds), 500 at most, and how many match:
   * on every change of the copy.
   */
  Rpc.make("WatchIssues", {
    payload: { view: Schema.String },
    success: IssuesPage,
    stream: true,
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
