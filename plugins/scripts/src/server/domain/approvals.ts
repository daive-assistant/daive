import {
  CORE_RULES_OWNER,
  type LaunchedBy,
  type OperationPreview,
  type ProjectVariable,
  type Text,
  textOf,
} from "@daive/sdk/contracts"
import type { RunBehind } from "@daive/sdk/server"
import { ScriptMessages } from "../../messages.ts"
import {
  APPROVALS_VERSION,
  type Approval,
  ApprovalsFile,
  type FileFingerprint,
} from "../../shared/folderDigest.ts"
import type { DeclaredWrite, SaveApproval } from "../../shared/rpcs.ts"
import { changedFiles } from "./scriptFolder.ts"

/**
 * Which scripts I approved on this machine, and what that decides: which script starts with nobody
 * watching, and which of its writes leave without asking me. A script lives in git: a colleague's
 * change arrives by `git pull`, and code I never saw must not start alone. So a run nobody watches
 * starts a script only as I last approved its folder, every file of it: saved in Daive's editor,
 * launched by me, or answered yes on the card that says it changed. Pure.
 */

// The file and its schema are shared with the sandbox entry, which seeds approvals.
export {
  APPROVALS_FILE,
  APPROVALS_VERSION,
  Approval,
  ApprovalsFile,
} from "../../shared/folderDigest.ts"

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

/** What decides the start of a script, read at that moment. */
export interface Start {
  readonly behind: RunBehind
  /** My gesture on this very run (`Grant.gesture`): my launch, my go-ahead. Never a step's. */
  readonly gesture: boolean
  /** Claude started it with no card, by calling a tool that launched it or a run it is a step of. */
  readonly byTool: boolean
  /**
   * Its folder, as it would run, is as I approved it on this machine, and so is each variable of
   * the project it uses.
   */
  readonly approved: boolean
  /** Its `script.json` declares writes it would make without asking me. */
  readonly writes: boolean
}

/**
 * What the start of a script does:
 * - `start`: it starts. `record`: its folder is approved as it is, by my launch. `writes`: the
 *   writes it declares leave without asking me; otherwise every write of the run asks.
 * - `ask`: a card waits for my yes, which approves the folder as the card read it, with the writes
 *   it declares, and starts the script.
 */
export type Admission =
  | { readonly _tag: "start"; readonly record: boolean; readonly writes: boolean }
  | { readonly _tag: "ask" }

/**
 * The admission of a script:
 *
 * | who launched the run | folder as I approved it | not as I approved it |
 * |---|---|---|
 * | me, by my gesture (the dialog, a firing I released) | starts, its writes approved | asks when it declares writes; else starts, and my launch approves it |
 * | me, with no gesture of mine on this run (a step of a run of mine) | starts, its writes approved | starts, approves nothing: every write asks |
 * | me, but Claude called the tool that launched it, or a run above it | starts, its writes approved | asks: Claude may have just written it |
 * | a rule or a plugin alone, or a step of their run | starts, its writes approved | asks |
 *
 * What a script launches is not my gesture: a step never approves anything by itself.
 */
export const admissionOf = ({ behind, gesture, byTool, approved, writes }: Start): Admission => {
  if (approved) return { _tag: "start", record: false, writes: true }
  if (behind !== "me") return { _tag: "ask" }
  if (!gesture) return byTool ? { _tag: "ask" } : { _tag: "start", record: false, writes: false }
  return writes ? { _tag: "ask" } : { _tag: "start", record: true, writes: false }
}

/** Whether Claude launched one of `runs` (a run and those above it) by calling a tool. */
export const startedByTool = (runs: ReadonlyArray<{ readonly launchedBy: LaunchedBy }>): boolean =>
  runs.some(({ launchedBy }) => launchedBy._tag === "Session" && launchedBy.tool !== undefined)

/** The most of a variable's value a card shows, in characters. */
const VALUE_SHOWN = 500

/** Each of `variables` with its value of now, for the card of a script that uses it. */
const variableFacts = (variables: ReadonlyArray<ProjectVariable>): ReadonlyArray<Fact> =>
  variables.map((one) => {
    const value = textOf(one.value, one.type)
    return {
      label: ScriptMessages.text("guard.variable", { name: one.name }),
      value: value.length > VALUE_SHOWN ? `${value.slice(0, VALUE_SHOWN)}…` : value,
    }
  })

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

/**
 * What a save approves beyond the files its editor shows (`shown`): each other file of the folder
 * read as `now`, whether it changed since the approval `change` was measured against, and the
 * `writes` its `script.json` declares; and whether the folder is approved as it is, or which of
 * the files shown changed since.
 */
export const saveApprovalOf = (
  digest: string,
  now: ReadonlyArray<FileFingerprint>,
  change: Change,
  shown: ReadonlyArray<string>,
  writes: ReadonlyArray<DeclaredWrite>,
): SaveApproval => {
  const changed = new Set(change.files)
  const paths = new Set(now.map((one) => one.path))
  return {
    digest,
    unseen: change.unseen,
    approved: !change.unseen && change.files.length === 0,
    shownChanged: shown.filter((path) => paths.has(path) && (change.unseen || changed.has(path))),
    others: now
      .filter((one) => !shown.includes(one.path))
      .map((one) => ({ path: one.path, changed: change.unseen || changed.has(one.path) })),
    writes,
  }
}

/** The id a confirm card of a changed script names as its operation. */
export const START_OPERATION = "scripts.start"

type Fact = OperationPreview["facts"][number]

/**
 * Who started a run nobody is watching, for its card: my automation or a plugin's rule by its
 * name (its id when it has none), a plugin's trigger by its id.
 */
export const startedByOf = (by: LaunchedBy): Fact | null => {
  if (by._tag === "Trigger") {
    return { label: ScriptMessages.text("guard.byPlugin"), value: by.trigger }
  }
  if (by._tag !== "Rule") return null
  const mine = `${CORE_RULES_OWNER}/`
  const named = by.name !== undefined && by.name.trim() !== "" ? by.name : null
  return by.rule.startsWith(mine)
    ? {
        label: ScriptMessages.text("guard.byAutomation"),
        value: named ?? by.rule.slice(mine.length),
      }
    : { label: ScriptMessages.text("guard.byPlugin"), value: named ?? by.rule }
}

/** What the card of a script that is not as I approved it is drawn from. */
export interface StartCard {
  readonly name: string
  readonly change: Change
  /** The variables it uses that are not as I approved them. */
  readonly variables: ReadonlyArray<ProjectVariable>
  /** The page of its editor. */
  readonly editor: string
  /** The writes it declares: after my yes, each leaves without asking me. */
  readonly writes: ReadonlyArray<DeclaredWrite>
  /** The secrets it declares: my yes here gives none, the vault's page does. */
  readonly secrets: ReadonlyArray<string>
  /** Who launched the tree of its run. */
  readonly launchedBy: LaunchedBy
}

/**
 * The card a run waits on when its script is not as I approved it: who started it when I did not,
 * what changed, by file, each write it would make without asking me, and a link to its editor. Yes
 * approves the folder, as the card read it, and starts the script; no ends the run. A variable that
 * changed is shown with its value: yes lets this run use it, and approves it for no other (only I
 * do, in Tooling › Variables).
 */
export const startPreview = (card: StartCard): OperationPreview => {
  const { name, change } = card
  const files = filesLine(change.files)
  const label: Text = ScriptMessages.text(
    change.unseen
      ? "guard.unseen"
      : change.files.length === 0 && card.variables.length > 0
        ? "guard.variables"
        : "guard.changed",
    { name },
  )
  const startedBy = startedByOf(card.launchedBy)
  return {
    operation: START_OPERATION,
    label,
    target: null,
    // A link and nothing else: the sentence is the label's, in the catalog. The app's routes are
    // under its hash.
    text: `[${name}](#${card.editor})`,
    facts: [
      ...(startedBy === null ? [] : [startedBy]),
      ...(change.files.length === 0
        ? []
        : [{ label: ScriptMessages.text("guard.files"), value: files }]),
      ...variableFacts(card.variables),
      ...card.writes.map((write) => ({
        label: ScriptMessages.text("guard.write", { label: write.label }),
        value: write.function,
      })),
      ...(card.secrets.length === 0
        ? []
        : [{ label: ScriptMessages.text("guard.secrets"), value: card.secrets.join(", ") }]),
    ],
  }
}

/** The id a confirm card of a step's code names as its operation. */
export const STEP_OPERATION = "scripts.step"

/** `code` as a Markdown block nothing in it closes. */
const fenced = (code: string): string => {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map(([ticks]) => ticks.length))
  const fence = "`".repeat(longest + 1)
  return `${fence}ts\n${code}\n${fence}`
}

/**
 * The card a run waits on when the code of one of its steps is not as I approved it: the code
 * itself, whole, and who started it when I did not. Yes approves this code, and runs it.
 */
export const stepPreview = (card: {
  readonly title: string
  /** Its code is as I approved it: only a variable it uses is not. */
  readonly approved: boolean
  readonly unseen: boolean
  readonly code: string
  readonly variables: ReadonlyArray<ProjectVariable>
  readonly launchedBy: LaunchedBy
}): OperationPreview => {
  const startedBy = startedByOf(card.launchedBy)
  return {
    operation: STEP_OPERATION,
    label: ScriptMessages.text(
      card.approved
        ? "guard.stepVariables"
        : card.unseen
          ? "guard.stepUnseen"
          : "guard.stepChanged",
      { name: card.title },
    ),
    target: null,
    text: fenced(card.code),
    facts: [...(startedBy === null ? [] : [startedBy]), ...variableFacts(card.variables)],
  }
}
