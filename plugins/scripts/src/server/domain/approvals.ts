import type { OperationPreview, Text } from "@daive/sdk/contracts"
import type { RunBehind } from "@daive/sdk/server"
import { Schema } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { changedFiles, type FileFingerprint } from "./scriptFolder.ts"

/**
 * Which scripts I approved on this machine, and what that decides. A script lives in git: a
 * colleague's change arrives by `git pull`, and code I never saw must not start alone. So a run
 * nobody watches starts a script only as I last approved its folder, every file of it: saved in
 * Daive's editor, launched by me, or answered yes on the card that says it changed. Pure.
 */

/** The file of the approvals, in the plugin's data folder: per machine, never in git. */
export const APPROVALS_FILE = "approvals.json"

/** The version of the approvals file this plugin reads and writes. */
export const APPROVALS_VERSION = 1

const Fingerprint = Schema.Struct({ path: Schema.String, hash: Schema.String })

/** One script as I approved it: its folder's digest, each file's fingerprint, and when. */
export const Approval = Schema.Struct({
  /** The digest of every file of its folder (`digestOfFingerprints`): what would run. */
  digest: Schema.String,
  /** The fingerprint of each file then, to name the files that changed since. */
  files: Schema.Array(Fingerprint),
  /** Epoch milliseconds. */
  at: Schema.Number,
})
export type Approval = typeof Approval.Type

/** The approvals file: one approval per script, by name; the latest replaces the one before. */
export const ApprovalsFile = Schema.Struct({
  version: Schema.Literal(APPROVALS_VERSION),
  scripts: Schema.Record(Schema.String, Approval),
})
export type ApprovalsFile = typeof ApprovalsFile.Type

/** How the approvals file is kept (`PluginFiles`). */
export const APPROVALS_SPEC = {
  schema: ApprovalsFile,
  version: APPROVALS_VERSION,
  empty: { version: APPROVALS_VERSION, scripts: {} } as ApprovalsFile,
  mode: 0o600,
} as const

/** The approval of the script `name`, when it has one. */
export const approvalOf = (file: ApprovalsFile, name: string): Approval | undefined =>
  Object.hasOwn(file.scripts, name) ? file.scripts[name] : undefined

/** Whether the script `name` is approved as the folder of digest `digest`. */
export const isApproved = (file: ApprovalsFile, name: string, digest: string): boolean =>
  approvalOf(file, name)?.digest === digest

/** `file` with the script `name` approved as `approval`. */
export const withApproval = (
  file: ApprovalsFile,
  name: string,
  approval: Approval,
): ApprovalsFile => ({
  version: APPROVALS_VERSION,
  scripts: { ...file.scripts, [name]: approval },
})

/**
 * What the start of a script does, from who is behind its run:
 * - `refuse`: nobody is behind it (a plugin's trigger): nothing is spawned, ever.
 * - `start`: I am behind it. `record` when I launched this very run (the dialog, a firing I
 *   released): its folder is approved as it is. A step of my run starts too, and records nothing:
 *   what a script launches is not my gesture.
 * - `approved`: a rule fired alone: it starts only as I approved it, and asks me otherwise.
 */
export type Admission =
  | { readonly _tag: "refuse" }
  | { readonly _tag: "start"; readonly record: boolean }
  | { readonly _tag: "approved" }

/** The admission of a run launched by `behind`; `step`: it is a step of another run. */
export const admissionOf = (behind: RunBehind, step: boolean): Admission => {
  switch (behind) {
    case "nobody":
      return { _tag: "refuse" }
    case "me":
      return { _tag: "start", record: !step }
    case "rule":
      return { _tag: "approved" }
  }
}

/** The most file names a card or a sentence lists. */
export const FILES_SHOWN = 12

/** `files` as one line: the first `FILES_SHOWN`, then how many more. */
export const filesLine = (files: ReadonlyArray<string>): string => {
  const shown = files.slice(0, FILES_SHOWN).join(", ")
  return files.length > FILES_SHOWN ? `${shown}, +${files.length - FILES_SHOWN}` : shown
}

/** What changed in a script's folder since I approved it. */
export interface Change {
  /** I never approved this script on this machine: `files` are all of its files. */
  readonly unseen: boolean
  /** The files changed, added or removed since, by path. */
  readonly files: ReadonlyArray<string>
}

/** The change of a folder that reads as `now`, against the approval of its script (none: unseen). */
export const changeSince = (
  approval: Approval | undefined,
  now: ReadonlyArray<FileFingerprint>,
): Change =>
  approval === undefined
    ? { unseen: true, files: now.map((one) => one.path).toSorted() }
    : { unseen: false, files: changedFiles(approval.files, now) }

/** The id a confirm card of a changed script names as its operation. */
export const START_OPERATION = "scripts.start"

/**
 * The card a run a rule launched alone waits on when its script is not as I approved it: what
 * changed, by file, and a link to its editor (`editor`, a page of Daive). Yes approves the folder
 * as the card read it and starts the script; no ends the run.
 */
export const changedPreview = (name: string, change: Change, editor: string): OperationPreview => {
  const files = filesLine(change.files)
  const label: Text = ScriptMessages.text(change.unseen ? "guard.unseen" : "guard.changed", {
    name,
    files,
  })
  return {
    operation: START_OPERATION,
    label,
    target: null,
    // A link and nothing else: the sentence is the label's, in the catalog.
    text: `[${name}](${editor})`,
    facts:
      change.files.length === 0
        ? []
        : [{ label: ScriptMessages.text("guard.files"), value: files }],
  }
}
