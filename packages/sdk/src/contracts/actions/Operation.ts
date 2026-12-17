import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { InputSpec, OutputSpec } from "./Specs.ts"

/**
 * An operation is a read or a write that a target kind offers on its targets, for any action to
 * use. It is declared once, typed, in the core's registry; nobody launches it. A session tool is
 * one way to reach it (derived by the core), a run's body another (`RunScope.operate`).
 */
export const OperationEffect = Schema.Literals(["read", "write"])
export type OperationEffect = typeof OperationEffect.Type

/** What the web and the editors know of an operation. */
export const OperationInfo = Schema.Struct({
  /** `<plugin>.<name>` (`forge.post_comment`); `name` matches `^[a-z][a-z0-9_]{0,39}$`. */
  id: Schema.String,
  plugin: Schema.String,
  /**
   * The target kind it works on, one of the plugin's; for one that takes no target, the kind it
   * belongs to (what it creates).
   */
  kind: Schema.String,
  /** It runs on no target of `kind`: it makes one. Its tool has no `target` parameter. */
  targetless: Schema.optionalKey(Schema.Boolean),
  label: Text,
  /** In English, for models: the tool's description. */
  description: Schema.String,
  /** The same specs as actions. The target itself is not an input. */
  inputs: Schema.Array(InputSpec),
  /**
   * A `{ target }` output of a write names a target it created: the core links it `produced` to
   * the run it ran for. Each output's `trust`, else the operation's, is the trust of its value.
   */
  outputs: Schema.Array(OutputSpec),
  effect: OperationEffect,
  /**
   * The person confirms each call before it leaves, on a preview of exactly what it does. Every
   * write does, whatever the session's mode and whoever launched the run: nothing allows one in
   * advance.
   */
  confirm: Schema.Boolean,
  /** Who wrote what it returns: `team` / `outside` results reach a model fenced. */
  trust: Trust,
})
export type OperationInfo = typeof OperationInfo.Type

/**
 * A tool a plugin gives the sessions, besides the operations': its words for the reader, and
 * whether an action may name it (`offered`, what an agent lets Claude call). The model sees it as
 * `mcp__daive__<name>`.
 */
export const SessionToolInfo = Schema.Struct({
  /** `<plugin>.<name>`: what an action names it by (`operationToolName` gives `name`). */
  id: Schema.String,
  /** As a session's spec names it: `<plugin>_<name>`. */
  name: Schema.String,
  plugin: Schema.String,
  /** Its line in a conversation; `null` when the plugin gave none. */
  label: Schema.NullOr(Text),
  /** In English, for models: what it is for. */
  description: Schema.String,
  /** It acts toward the outside. */
  writes: Schema.Boolean,
  /** An action may name it. */
  offered: Schema.Boolean,
  /** Every session has it. */
  everywhere: Schema.Boolean,
  /** It asks the person at every call, whatever the session's mode. Absent: it does not. */
  confirm: Schema.optionalKey(Schema.Boolean),
})
export type SessionToolInfo = typeof SessionToolInfo.Type

/** The session tool name of an operation: `forge.post_comment` → `forge_post_comment`. */
export const operationToolName = (id: string): string => id.replace(/[.-]/g, "_")
