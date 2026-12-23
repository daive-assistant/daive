import {
  hintOfWorkspace,
  type Launchable,
  parseSubjectKey,
  subjectKey,
  type Value,
  type When,
  type Workspace,
  whenWordsOf,
} from "@daive/sdk/contracts"
import { runsAnywhere } from "../../shared/actions.ts"
import {
  DOCUMENT_VERSION,
  LABEL_AT_MOST,
  NEW_SESSION,
  type ScheduleDocument,
} from "../../shared/document.ts"
import type { ProposeScheduleInput } from "../../shared/plugin.ts"
import { foldName } from "../../shared/sentence.ts"

/** What a proposal reads besides its input: the catalog, the workspaces, now and the zone. */
export interface ProposalContext {
  /** The actions I can launch, `null` while the catalog is read. */
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly workspaces: ReadonlyArray<Workspace> | null
  /** Each launchable's label, already in words. */
  readonly labelOf: (launchable: Launchable) => string
  readonly now: number
  readonly zone: string
}

/** A schedule as Claude proposes it, read the way the schedules' page reads a sentence. */
export interface Proposal {
  readonly label: string
  /** `null`: the moment says nothing the page reads. */
  readonly when: When | null
  /** « 09:00, not said »: a moment said without its time. */
  readonly assumedTime: boolean
  /** A `subjectKey`; `"session:new"` when `action` was left out. */
  readonly action: string
  /** The action asked for names none this project has: its name as Claude wrote it. */
  readonly unknownAction: string | null
  readonly inputs: Readonly<Record<string, Value>>
  /**
   * The folder it runs in; `null`: none named that fits, and more than one is known, or its action
   * needs none.
   */
  readonly workspace: Workspace | null
  /** The workspace asked for names none here: its name as Claude wrote it. */
  readonly unknownWorkspace: string | null
  /** The launchable `action` names; `null` when it names none, `undefined` while the catalog is read. */
  readonly launchable: Launchable | null | undefined
}

/** The name of an action, from its `subjectKey`: what follows its kind. */
const nameOfKey = (key: string): string => key.slice(key.indexOf(":") + 1)

/** The action `wanted` names, by its key, its label or its name: case, dashes and spaces equal. */
const launchableNamed = (
  wanted: string,
  launchables: ReadonlyArray<Launchable>,
  labelOf: ProposalContext["labelOf"],
): Launchable | null => {
  const folded = foldName(wanted)
  return (
    launchables.find((one) => subjectKey(one.subject) === wanted.trim()) ??
    launchables.find(
      (one) =>
        foldName(labelOf(one)) === folded ||
        foldName(nameOfKey(subjectKey(one.subject))) === folded,
    ) ??
    null
  )
}

/** The workspace `wanted` names (its id, else its name), or the only one known when none is named. */
const workspaceNamed = (
  wanted: string | undefined,
  all: ReadonlyArray<Workspace>,
): { readonly workspace: Workspace | null; readonly unknown: string | null } => {
  const only = all.length === 1 ? (all[0] ?? null) : null
  if (wanted === undefined || wanted.trim() === "") return { workspace: only, unknown: null }
  const folded = foldName(wanted)
  const found =
    all.find((one) => one.id === wanted.trim()) ??
    all.find((one) => foldName(one.name) === folded) ??
    null
  return { workspace: found, unknown: found === null ? wanted.trim() : null }
}

/**
 * What `input` (the call of `propose_schedule`) proposes: its moment read by `whenWordsOf`, its
 * action by key, label or name (a missing one is a new session with `message`), its workspace by
 * id or name, the only one known when none is named. Nothing is guessed: a name that fits none
 * stays unknown, and the card says so. Pure.
 */
export const proposalOf = (input: ProposeScheduleInput, context: ProposalContext): Proposal => {
  const words = whenWordsOf(input.when, context.now, context.zone)
  const { workspace, unknown: unknownWorkspace } = workspaceNamed(
    input.workspace,
    context.workspaces ?? [],
  )
  const asked = input.action?.trim() ?? ""
  const base = {
    label: input.label.trim().slice(0, LABEL_AT_MOST).trim(),
    when: words?.when ?? null,
    assumedTime: words?.assumedTime === true,
    workspace,
    unknownWorkspace,
  }
  if (asked === "") {
    const message = input.message?.trim() ?? ""
    return {
      ...base,
      action: NEW_SESSION,
      unknownAction: null,
      inputs: message === "" ? {} : { message },
      launchable:
        context.launchables === null
          ? undefined
          : launchableNamed(NEW_SESSION, context.launchables, context.labelOf),
    }
  }
  if (context.launchables === null) {
    return {
      ...base,
      action: asked,
      unknownAction: null,
      inputs: input.inputs ?? {},
      launchable: undefined,
    }
  }
  const named = launchableNamed(asked, context.launchables, context.labelOf)
  return {
    ...base,
    // It works in none: whichever was named, or the only one known, is left out.
    ...(runsAnywhere(named) ? { workspace: null, unknownWorkspace: null } : {}),
    action: named === null ? asked : subjectKey(named.subject),
    unknownAction: named === null ? asked : null,
    inputs: input.inputs ?? {},
    launchable: named,
  }
}

/** The file this proposal would be, when it is whole: a moment, a name, an action, and a folder unless it needs none. */
export const documentOf = (proposal: Proposal): ScheduleDocument | null => {
  const { when, workspace } = proposal
  if (
    when === null ||
    when._tag === "Once" ||
    proposal.label === "" ||
    (workspace === null && !runsAnywhere(proposal.launchable)) ||
    proposal.unknownAction !== null ||
    parseSubjectKey(proposal.action) === null ||
    (proposal.action === NEW_SESSION && typeof proposal.inputs.message !== "string")
  ) {
    return null
  }
  return {
    version: DOCUMENT_VERSION,
    label: proposal.label,
    when,
    action: proposal.action,
    inputs: proposal.inputs,
    ...(workspace === null ? {} : { workspace: hintOfWorkspace(workspace) }),
  }
}

/**
 * The sentence the schedules' page reads back into this proposal (`Open`): its moment as Claude
 * wrote it, then what runs (the action's label, or the message of a new session), then `in
 * <workspace>`. The inputs of an action are not in a sentence: the page asks for them.
 */
export const sentenceOfProposal = (
  input: ProposeScheduleInput,
  proposal: Proposal,
  labelOf: ProposalContext["labelOf"],
): string => {
  const what =
    proposal.launchable != null && proposal.action !== NEW_SESSION
      ? labelOf(proposal.launchable)
      : proposal.action === NEW_SESSION
        ? typeof proposal.inputs.message === "string"
          ? proposal.inputs.message
          : proposal.label
        : proposal.action
  const where = proposal.workspace === null ? "" : ` in ${proposal.workspace.name}`
  return `${input.when.trim()}, ${what}${where}`
}
