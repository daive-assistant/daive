import { Schema } from "effect"

/** The permission modes of Claude Code a session of Daive may run in. */
export const PermissionMode = Schema.Literals(["default", "acceptEdits", "plan", "auto"])
export type PermissionMode = typeof PermissionMode.Type

/**
 * What a session opened on a target of a kind may use (`TargetKind.session`): Claude Code's tools
 * it must not use, the only Daive tools it gets, and the modes it is meant to run in.
 */
export const TargetSessionPolicy = Schema.Struct({
  /** Rules as Claude Code reads them (`Bash(git push:*)`), added to its deny list. */
  disallowedTools: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The only Daive tools it gets, by their name (`debug_read_finding`); without it, every one. */
  daiveTools: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The modes it is meant for: the launch dialog warns when another is chosen. */
  modes: Schema.optionalKey(Schema.Array(PermissionMode)),
})
export type TargetSessionPolicy = typeof TargetSessionPolicy.Type
