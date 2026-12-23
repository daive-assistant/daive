import {
  type ActionDef,
  BindingIssueMessages,
  bindingsFollowing,
  DefIssueMessages,
  type InputSpec,
  type Issue,
  type IssuesContext,
  issueOf,
  launchableIssues,
  launchableOfAction,
  nameChanges,
  type PlacementRule,
  placementFollowing,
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

/** The file with its inputs become `inputs`: what fills one, or is named after it, follows it. */
export const withInputs = (file: ScriptFile, inputs: ReadonlyArray<InputSpec>): ScriptFile => {
  const changes = nameChanges(file.inputs, inputs)
  const { example, ...rest } = file
  const kept = Object.entries(example ?? {}).flatMap(([name, value]) => {
    const now = changes.renamed.find((one) => one.from === name)?.to ?? name
    return inputs.some((input) => input.name === now) ? [[now, value] as const] : []
  })
  return {
    ...rest,
    inputs,
    ...(kept.length === 0 ? {} : { example: Object.fromEntries(kept) }),
    bindings: bindingsFollowing(file.bindings, changes),
    ...(file.placement === undefined
      ? {}
      : { placement: placementFollowing(file.placement, changes) }),
  }
}

/**
 * The placement: `Here`, the default, is kept out of the file; `Isolated` is named after an input
 * (`name`), keeping what it already says (`base`, `when`, `branch`) when it was isolated already.
 * `NoWorkspace` is of the whole script, and takes with it all that says which workspace.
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
    case "NoWorkspace": {
      // Nothing is left of where it worked: neither the workspaces it was kept to nor a location of
      // one kind of target, which the editor no longer shows.
      const { workspaces: _, ...anywhere } = rest
      return {
        ...anywhere,
        bindings: rest.bindings.map(({ placement: _, ...binding }) => binding),
        placement: { _tag: "NoWorkspace" },
      }
    }
    case "Isolated": {
      const kept = current?._tag === "Isolated" ? current : { _tag: "Isolated" as const }
      const { name: _, ...others } = kept
      return { ...rest, placement: name === undefined ? others : { ...others, name } }
    }
    case "TargetBranch":
      return { ...rest, placement: { _tag: "TargetBranch" } }
  }
}

/** What the insert button types for the input `name`: how the default export reads it. */
export const insertTextOf = (name: string): string => `input.${name}`
