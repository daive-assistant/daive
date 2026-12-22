import {
  branchSlugOf,
  type Issue,
  issueOf,
  LatePolicy,
  parseSubjectKey,
  perDayOf,
  remotePathOf,
  Value,
  When,
  type Workspace,
  whenIssue,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { ScheduleMessages } from "../messages.ts"

/** The version of a schedule's file this plugin writes, and the only one it reads. */
export const DOCUMENT_VERSION = 1

/** A schedule's name, the name of its file: lower case, digits and `-`, as an action's. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The longest label a schedule has. */
export const LABEL_AT_MOST = 80

/** The subject of a new session with its message: what a sentence that names no action runs. */
export const NEW_SESSION = "session:new"

/** A folder as another machine can find it: its remote (`host/path`, lower-case host), else its name. */
export const WorkspaceHint = Schema.Struct({
  repo: Schema.NullOr(Schema.String),
  name: Schema.String,
})
export type WorkspaceHint = typeof WorkspaceHint.Type

/**
 * One schedule, as it is kept in the project, in git: `<project>/schedules/<name>.json`. It says
 * what runs and when, never whether it runs here: that is this machine's (`machine.json`).
 */
export const ScheduleDocument = Schema.Struct({
  version: Schema.Literal(DOCUMENT_VERSION),
  label: Schema.String.check(Schema.isMaxLength(LABEL_AT_MOST)),
  /** Never `Once`: a one-time run is a launch with `RunStart.NotBefore` (03). */
  when: When,
  /** `subjectKey` of the action: "script:weekly-digest", "agent:review", "session:new". */
  action: Schema.String,
  inputs: Schema.Record(Schema.String, Value),
  workspace: Schema.optionalKey(WorkspaceHint),
  /** Absent: `DEFAULT_LATE` (once, within 12 hours). */
  late: Schema.optionalKey(LatePolicy),
})
export type ScheduleDocument = typeof ScheduleDocument.Type

const decodeDocument = Schema.decodeUnknownResult(ScheduleDocument)

/** The document of a schedule file's JSON, as read. A file of another version does not decode. */
export const decodeDocumentJson = (json: unknown) => decodeDocument(json)

/** Whether `json` says it is of a version newer than the one this plugin reads. */
export const isNewer = (json: unknown): boolean =>
  typeof json === "object" &&
  json !== null &&
  "version" in json &&
  typeof json.version === "number" &&
  json.version > DOCUMENT_VERSION

const encodeDocument = Schema.encodeSync(ScheduleDocument)

/** The text of a schedule file: its keys in a stable order, two spaces, a final new line. */
export const textOf = (document: ScheduleDocument): string => {
  const encoded = encodeDocument({ ...document, version: DOCUMENT_VERSION })
  const ordered = {
    version: encoded.version,
    label: encoded.label,
    when: encoded.when,
    action: encoded.action,
    inputs: encoded.inputs,
    ...(encoded.workspace === undefined
      ? {}
      : { workspace: { repo: encoded.workspace.repo, name: encoded.workspace.name } }),
    ...(encoded.late === undefined
      ? {}
      : { late: { run: encoded.late.run, within: encoded.late.within } }),
  }
  return `${JSON.stringify(ordered, null, 2)}\n`
}

/** The name a schedule takes when nothing else does. */
const FALLBACK_NAME = "schedule"

/** "Weekly digest" gives "weekly-digest"; "-2", "-3" when taken; "schedule" when nothing is left. */
export const nameFor = (label: string, taken: ReadonlySet<string>): string => {
  const base = branchSlugOf(label) || FALLBACK_NAME
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const name = `${base.slice(0, 64 - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.has(name)) return name
  }
}

/** The repository of a remote as a hint says it: `host/path`, the host in lower case. */
const repoOf = (remote: string | null): string | null => {
  if (remote === null) return null
  const read = remotePathOf(remote)
  return read === null ? null : `${read.host}/${read.path}`
}

/** How another machine finds `workspace`: by its remote, else by its name. */
export const hintOf = (workspace: Workspace): WorkspaceHint => ({
  repo: repoOf(workspace.remote),
  name: workspace.name,
})

/** The one of `candidates`, or `null` when there is none or more than one. */
const onlyOne = (candidates: ReadonlyArray<Workspace>): Workspace | null =>
  candidates.length === 1 ? (candidates[0] ?? null) : null

/** Same repo, then same name among several clones; no repo: same name. `null`: none, or no way to choose. */
export const workspaceFor = (
  hint: WorkspaceHint,
  all: ReadonlyArray<Workspace>,
): Workspace | null => {
  if (hint.repo === null) return onlyOne(all.filter((one) => one.name === hint.name))
  const clones = all.filter((one) => repoOf(one.remote) === hint.repo)
  if (clones.length <= 1) return onlyOne(clones)
  return onlyOne(clones.filter((one) => one.name === hint.name))
}

/** How often an action may run, by what it opens. */
export const FREQUENCY = { newSession: 4, opensClaude: 96 } as const

/**
 * By field: label empty, `whenIssue`, `Once`, an action `parseSubjectKey` refuses, and, when the
 * action is known, `perDayOf(when)` over `FREQUENCY` (`session:new`, then a kind that always opens
 * a session). Scripts have no bound.
 */
export const scheduleIssues = (
  document: ScheduleDocument,
  action: { readonly opensSession: boolean } | null,
  zone: string,
  now: number,
): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (document.label.trim() === "") {
    issues.push(issueOf(ScheduleMessages.text("issue.label"), "label"))
  }
  if (document.when._tag === "Once") {
    issues.push(issueOf(ScheduleMessages.text("issue.once"), "when"))
  } else {
    const wrong = whenIssue(document.when, zone, now)
    if (wrong !== null) issues.push(issueOf(wrong, "when"))
  }
  if (document.action === "") {
    issues.push(issueOf(ScheduleMessages.text("issue.noAction"), "action"))
  } else if (parseSubjectKey(document.action) === null) {
    issues.push(
      issueOf(ScheduleMessages.text("issue.action", { action: document.action }), "action"),
    )
  } else if (action !== null && document.when._tag !== "Once") {
    const perDay = perDayOf(document.when, zone)
    if (document.action === NEW_SESSION && perDay > FREQUENCY.newSession) {
      issues.push(issueOf(ScheduleMessages.text("issue.tooOftenSession"), "when"))
    } else if (action.opensSession && perDay > FREQUENCY.opensClaude) {
      issues.push(issueOf(ScheduleMessages.text("issue.tooOftenClaude"), "when"))
    }
  }
  return issues
}

/** The issue codes `scheduleIssues` gives for a one-time run and for too frequent a schedule. */
export const ISSUE_CODES = {
  once: `${ScheduleMessages.namespace}.issue.once`,
  tooOftenSession: `${ScheduleMessages.namespace}.issue.tooOftenSession`,
  tooOftenClaude: `${ScheduleMessages.namespace}.issue.tooOftenClaude`,
} as const
