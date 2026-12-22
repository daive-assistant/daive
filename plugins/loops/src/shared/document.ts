/**
 * A loop I keep: the values of the form under a name, one file of the project each, in git. Read
 * and written by the server, filled in by the form.
 */
import { branchSlugOf, type Issue, issueOf, type Value, WorkspaceHint } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { LoopsMessages } from "../messages.ts"
import { isPlan, planOf } from "./loop.ts"

/** The version of a loop's file this plugin writes, and the only one it reads. */
export const DOCUMENT_VERSION = 1

/** A loop's name, the name of its file and of its action: lower case, digits and `-`. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The action of a loop I do not keep (`loop:new`): no file takes its name. */
export const UNNAMED = "new"

/** The longest label a loop has. */
export const LABEL_AT_MOST = 80

/** The modes a loop's session offers, as the core's `session:new` lists them. */
export const LOOP_MODES = ["default", "acceptEdits", "plan", "auto"] as const

/**
 * A loop kept in the project, in git: `<project>/loops/<name>.json`. It says what to do and until
 * when, and may name the only workspaces it works in; the folder itself is picked at each launch.
 */
export const LoopDocument = Schema.Struct({
  version: Schema.Literal(DOCUMENT_VERSION),
  label: Schema.String.check(Schema.isMaxLength(LABEL_AT_MOST)),
  goal: Schema.String,
  /** `null`: a watch, which ends at its bounds. */
  check: Schema.NullOr(Schema.String),
  /** `# failed = 0`; `null`: done when the check succeeds. */
  until: Schema.NullOr(Schema.String),
  /** Minutes between two rounds; `null`: again at once. */
  every: Schema.NullOr(Schema.Number),
  rounds: Schema.Number,
  hours: Schema.Number,
  dollars: Schema.Number,
  mode: Schema.Literals(LOOP_MODES),
  isolated: Schema.Boolean,
  /** The only workspaces it works in, as each machine finds them; every one without it. */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
})
export type LoopDocument = typeof LoopDocument.Type

/** The inputs of the action a loop is, by name: what `document` says, `null` for what it leaves empty. */
export const inputsOf = (document: LoopDocument): Readonly<Record<string, Value>> => ({
  goal: document.goal,
  check: document.check,
  until: document.until,
  every: document.every,
  rounds: document.rounds,
  hours: document.hours,
  dollars: document.dollars,
  mode: document.mode,
  isolated: document.isolated,
})

/** What is wrong with `document`: its label, then what the form of a launch would say. */
export const documentIssues = (document: LoopDocument): ReadonlyArray<Issue> => {
  const plan = planOf(Object.entries(inputsOf(document)).map(([name, value]) => ({ name, value })))
  return [
    ...(document.label.trim() === "" ? [issueOf(LoopsMessages.text("issue.label"), "label")] : []),
    ...(isPlan(plan) ? [] : plan),
  ]
}

/** "Tests of shop" gives "tests-of-shop"; "-2", "-3" when taken; "loop" when nothing is left. */
export const nameFor = (label: string, taken: ReadonlySet<string>): string => {
  const base = branchSlugOf(label) || "loop"
  if (base !== UNNAMED && !taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const name = `${base.slice(0, 64 - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.has(name)) return name
  }
}
