import {
  Binding,
  Effects,
  InputSpec,
  Issue,
  type OperationInfo,
  OutputSpec,
  PlacementRule,
  Text,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { DeclaredWrite, declaredWritesOf } from "./rpcs.ts"
import { actionDefOfScript, type ScriptInfo, ScriptName, timeoutOf } from "./script.ts"

/**
 * A script of mine as Scripts tells it to the plugins that depend on it (`MyScripts`): what it is
 * and where it stands, never its code nor its folder. It is launched as any action of the catalog,
 * `{ kind: "script", name }`.
 */
export const MyScript = Schema.Struct({
  name: ScriptName,
  /** Its title, its name without one. */
  label: Text,
  /** One sentence, as I wrote it. */
  description: Schema.String,
  /** What it takes: each with its type, its choices, its help, its default, whether it is required. */
  inputs: Schema.Array(InputSpec),
  /**
   * What it gives: the values of the object it returns, by these names, are its run's `outputs`
   * (records and lists of records among them). What it returns beside goes to its log alone.
   */
  outputs: Schema.Array(OutputSpec),
  /** The kinds of target it plugs onto; none: launched on a workspace, or on nothing (`placement`). */
  bindings: Schema.Array(Binding),
  /** Where it runs; `NoWorkspace`: it needs none. */
  placement: Schema.optionalKey(PlacementRule),
  effects: Effects,
  /** The writes it declares: once it is approved, each leaves without asking me. */
  writes: Schema.Array(DeclaredWrite),
  /** The seconds it may run, what it waits for left out. */
  timeoutSeconds: Schema.Number,
  /**
   * I approved its folder on this machine, as it is now. Otherwise a run of it I did not launch
   * myself asks me: before it starts when nobody is behind it, before each of its writes always.
   */
  approved: Schema.Boolean,
  /** Why it does not start, if anything. */
  issues: Schema.Array(Issue),
  /** The fingerprint of its whole folder: another one is another script. */
  digest: Schema.String,
})
export type MyScript = typeof MyScript.Type

/** `script` as the plugins that depend on Scripts read it, its writes named by `functions`. */
export const myScriptOf = (
  script: ScriptInfo,
  functions: ReadonlyArray<Pick<OperationInfo, "id" | "label">>,
  approved: boolean,
): MyScript => ({
  name: script.name,
  label: actionDefOfScript(script).label,
  description: script.file.description,
  inputs: script.file.inputs,
  outputs: script.file.outputs,
  bindings: script.file.bindings,
  ...(script.file.placement === undefined ? {} : { placement: script.file.placement }),
  effects: script.file.effects,
  writes: declaredWritesOf(script.file, functions),
  timeoutSeconds: timeoutOf(script.file),
  approved,
  issues: script.issues,
  digest: script.digest,
})
