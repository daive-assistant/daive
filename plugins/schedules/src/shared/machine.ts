import { WorkspaceId } from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * What this machine knows of one schedule: whether it is on here, since when it may ring, and the
 * folder picked here. Never in git: the file says what and when, this machine whether.
 */
export const Here = Schema.Struct({
  on: Schema.Boolean,
  /** Nothing rings before this: when it was turned on, its moment changed, or a pause ends. `null`: paused until I resume. */
  from: Schema.NullOr(Schema.Number),
  /** `fingerprint(when)` that `from` was set for: another one, after a pull, moves `from` to now. */
  when: Schema.String,
  /** The folder picked on this machine, when the hint finds none. */
  workspace: Schema.optionalKey(WorkspaceId),
})
export type Here = typeof Here.Type

/** `<plugin data>/machine.json`: a name absent is "never turned on here". */
export const MachineFile = Schema.Struct({
  version: Schema.Literal(1),
  schedules: Schema.Record(Schema.String, Here),
})
export type MachineFile = typeof MachineFile.Type

export const MACHINE_FILE = {
  schema: MachineFile,
  version: 1,
  empty: { version: 1, schedules: {} },
} as const

/** The name of the file, in the plugin's data folder. */
export const MACHINE_FILE_NAME = "machine.json"
