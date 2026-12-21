import { fingerprint, type Value, type Workspace } from "@daive/sdk/contracts"
import { workspaceFor } from "./document.ts"
import type { ScheduleEntry } from "./rpcs.ts"

/** The fingerprint of a moment, as `Here.when` keeps it. */
export const momentOf = (when: unknown): string => fingerprint(when as Value)

/**
 * The workspace a schedule runs in on this machine: the one its hint finds, else the one picked
 * here (`Here.workspace`), when it is still one of `workspaces`. `null`: none.
 */
export const workspaceOfEntry = (
  entry: ScheduleEntry,
  workspaces: ReadonlyArray<Workspace>,
): Workspace | null => {
  const hint = entry.document?.workspace
  const found = hint === undefined ? null : workspaceFor(hint, workspaces)
  if (found !== null) return found
  const picked = entry.here?.workspace
  return picked === undefined ? null : (workspaces.find((one) => one.id === picked) ?? null)
}
