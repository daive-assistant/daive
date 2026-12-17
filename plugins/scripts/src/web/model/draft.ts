import {
  type ActionDef,
  BindingIssueMessages,
  DefIssueMessages,
  type InputSpec,
  type Issue,
  type IssuesContext,
  issueOf,
  isTextKey,
  launchableIssues,
  launchableOfAction,
  literal,
  type OutputSpec,
  type PlacementRule,
  type Text,
} from "@daive/sdk/contracts"
import { scriptFileIssues } from "../../shared/issues.ts"
import type { ScriptSource } from "../../shared/rpcs.ts"
import {
  actionDefOfScript,
  emptyScriptFile,
  SCRIPT_KIND,
  type ScriptFile,
} from "../../shared/script.ts"
import { starterOf } from "../../shared/starters.ts"

/** What the editor holds: the script as the person is writing it. */
export interface Draft {
  readonly name: string
  readonly file: ScriptFile
  readonly code: string
}

/** The file of a new script: nothing declared, it changes files here, launched on a workspace. */
export const emptyFile = (): ScriptFile => emptyScriptFile()

/** A new script, with the code of the starter `starter` (the blank one without it). */
export const newDraft = (starter?: string): Draft => ({
  name: "",
  file: emptyFile(),
  code: starterOf(starter),
})

/** The draft of a saved script. */
export const draftOf = (source: Pick<ScriptSource, "name" | "file" | "code">): Draft => ({
  name: source.name,
  file: source.file,
  code: source.code,
})

/** Whether two drafts say the same: what a save would change. */
export const sameDraft = (a: Draft, b: Draft): boolean =>
  a.name === b.name && a.code === b.code && JSON.stringify(a.file) === JSON.stringify(b.file)

const INPUT_NAME = /^[a-z][a-z0-9_]{0,39}$/

/**
 * What the wire would refuse before the server sees it (the schema's patterns), each on its field:
 * an input's or an output's name, a binding with no kind. The sentences are the core's own.
 */
const shapeIssues = (file: ScriptFile): ReadonlyArray<Issue> => [
  ...file.inputs.flatMap((input, index) =>
    INPUT_NAME.test(input.name)
      ? []
      : [issueOf(DefIssueMessages.text("inputNameInvalid"), `inputs.${index}.name`)],
  ),
  ...file.outputs.flatMap((output, index) =>
    INPUT_NAME.test(output.name)
      ? []
      : [issueOf(DefIssueMessages.text("inputNameInvalid"), `outputs.${index}.name`)],
  ),
  ...file.bindings.flatMap((binding, index) =>
    binding.kind === ""
      ? [issueOf(BindingIssueMessages.text("kindUnknown", { kind: "" }), `bindings.${index}.kind`)]
      : [],
  ),
]

/** Every issue the editor can tell by itself, as the server would, each on its field. */
export const draftIssues = (draft: Draft): ReadonlyArray<Issue> => [
  ...scriptFileIssues(draft.name, draft.file),
  ...shapeIssues(draft.file),
]

/** Whether the wire would refuse the draft (a field does not even have its shape). */
export const hasShapeIssues = (draft: Draft): boolean => shapeIssues(draft.file).length > 0

/**
 * The core's checks of the draft as a launchable (`launchableIssues`, as the catalog makes them of
 * a saved script), against the kinds of target of now: a binding on a kind nobody brings, a
 * default that does not fit its input, duplicate names, a placement that names no input. They keep
 * a script from launching; the issues of `draftIssues` keep it from being saved.
 */
export const launchIssuesOf = (draft: Draft, context: IssuesContext): ReadonlyArray<Issue> => {
  const def: ActionDef = actionDefOfScript({
    name: draft.name,
    file: draft.file,
    digest: "",
    issues: [],
  })
  return launchableIssues(launchableOfAction(SCRIPT_KIND, def), context)
}

/** The issues at `at` or under it (`inputs.0` holds `inputs.0.name`). */
export const issuesAt = (issues: ReadonlyArray<Issue>, at: string): ReadonlyArray<Issue> =>
  issues.filter(
    (issue) => issue.at !== undefined && (issue.at === at || issue.at.startsWith(`${at}.`)),
  )

/** When the editor shows its issues. */
export interface IssueGate {
  /** I tried to save. */
  readonly attempted: boolean
  /** The draft differs from what was loaded. */
  readonly dirty: boolean
  /** The draft comes from a saved script (not a new one). */
  readonly saved: boolean
  /** The fields I changed. */
  readonly touched: ReadonlySet<string>
}

/**
 * Whether `issue` shows: after a save attempt; on a saved script left as it is (its issues are
 * why it cannot run); on a field I touched. A new script says nothing before I type or save.
 */
export const issueShows = (issue: Issue, gate: IssueGate): boolean =>
  gate.attempted ||
  (gate.saved && !gate.dirty) ||
  [...gate.touched].some((at) => issue.at?.startsWith(at) === true)

/** The issues of no field the editor shows: they go above the form. */
export const unplacedIssues = (
  issues: ReadonlyArray<Issue>,
  placed: ReadonlyArray<string>,
): ReadonlyArray<Issue> =>
  issues.filter(
    (issue) =>
      issue.at === undefined ||
      !placed.some((at) => issue.at === at || issue.at?.startsWith(`${at}.`)),
  )

/** A name for a script from words: lower case, dashes, no accent ("Ready for review" gives `ready-for-review`). */
export const slugOf = (words: string): string =>
  words
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)

/** The text of a label the editor shows in a field: a literal as is, a key by its name. */
export const labelTextOf = (label: Text): string => (isTextKey(label) ? label.key : label.literal)

/** A new input, its name not taken. */
export const newInput = (taken: ReadonlyArray<{ readonly name: string }>): InputSpec => {
  const names = new Set(taken.map((one) => one.name))
  let n = 1
  while (names.has(`input_${n}`)) n++
  return { name: `input_${n}`, type: "string", label: literal(`input_${n}`) }
}

/** A new output, its name not taken. */
export const newOutput = (taken: ReadonlyArray<{ readonly name: string }>): OutputSpec => {
  const names = new Set(taken.map((one) => one.name))
  let n = 1
  while (names.has(`output_${n}`)) n++
  return {
    name: `output_${n}`,
    type: "string",
    label: literal(`output_${n}`),
    description: "",
  }
}

/**
 * The placement: `Here`, the default, is kept out of the file; `Isolated` is named after an input
 * (`name`), keeping what it already says (`base`, `when`, `branch`) when it was isolated already.
 */
export const withPlacement = (
  file: ScriptFile,
  tag: PlacementRule["_tag"],
  name?: string,
): ScriptFile => {
  const { placement: current, ...rest } = file
  switch (tag) {
    case "Here":
      return rest
    case "Isolated": {
      const kept = current?._tag === "Isolated" ? current : { _tag: "Isolated" as const }
      const { name: _, ...others } = kept
      return { ...rest, placement: name === undefined ? others : { ...others, name } }
    }
    case "TargetBranch":
      return { ...rest, placement: { _tag: "TargetBranch" } }
  }
}

/** Replaces the item at `index` of `items`. */
export const replaceAt = <A>(items: ReadonlyArray<A>, index: number, item: A): ReadonlyArray<A> =>
  items.map((one, at) => (at === index ? item : one))

/** `items` without the one at `index`. */
export const removeAt = <A>(items: ReadonlyArray<A>, index: number): ReadonlyArray<A> =>
  items.filter((_, at) => at !== index)

/** What the insert button types for the input `name`: how the default export reads it. */
export const insertTextOf = (name: string): string => `input.${name}`
