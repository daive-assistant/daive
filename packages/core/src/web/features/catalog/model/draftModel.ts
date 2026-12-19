import {
  fingerprint,
  isRunUnderWay,
  type LabelledRef,
  type Launchable,
  type LaunchDraft,
  type PlannedPlacement,
  type RunSummary,
  type TargetRef,
  targetKey,
  subjectKey,
  type Value,
  type WorkspaceGit,
} from "@daive/sdk/contracts"

/**
 * The card of a launch Claude drafted, as I correct it: what Claude asked, then what I changed.
 * Pure: the card keeps it in `launchDraftAtom` while the tab lives.
 */
export interface DraftEdits {
  /** The inputs as they will leave: Claude's, then what I typed over them. */
  readonly inputs: Readonly<Record<string, Value>>
  /** The workspace the plan runs in, when it asks me to pick one. */
  readonly workspace: string | null
  /** The targets, in order: Claude's, one I picked in place of one of them. */
  readonly targets: ReadonlyArray<LabelledRef>
  /** The targets I left out of a batch, by `refKey`. */
  readonly off: ReadonlyArray<string>
  /** Why I changed it, for Claude. */
  readonly note: string
}

/** A target as `kind:id`. */
export const refKey = (ref: TargetRef): string => `${ref.kind}:${ref.id}`

/** The card as Claude wrote it: its inputs and targets, the workspace it planned or the session's. */
export const editsOf = (draft: LaunchDraft, sessionWorkspace: string | null): DraftEdits => ({
  inputs: draft.asked.inputs,
  workspace: draft.planned[0]?.request.workspace ?? sessionWorkspace,
  targets: draft.asked.targets,
  off: [],
  note: "",
})

/** The targets that launch: those I did not leave out. */
export const keptTargets = (edits: DraftEdits): ReadonlyArray<LabelledRef> =>
  edits.targets.filter((target) => !edits.off.includes(refKey(target)))

/** Whether the input `name` is not what Claude asked. */
export const inputChanged = (draft: LaunchDraft, edits: DraftEdits, name: string): boolean =>
  fingerprint(draft.asked.inputs[name] ?? null) !== fingerprint(edits.inputs[name] ?? null)

/** The inputs with `name` back to Claude's value (gone when it gave none). */
export const resetInput = (draft: LaunchDraft, edits: DraftEdits, name: string): DraftEdits => {
  const { [name]: _, ...rest } = edits.inputs
  const asked = draft.asked.inputs[name]
  return { ...edits, inputs: asked === undefined ? rest : { ...rest, [name]: asked } }
}

/** `targets` with the one at `index` replaced by `picked`, unless it is already one of them. */
export const swapTarget = (edits: DraftEdits, index: number, picked: LabelledRef): DraftEdits => {
  const was = edits.targets[index]
  if (was === undefined || edits.targets.some((one) => refKey(one) === refKey(picked))) {
    return edits
  }
  return {
    ...edits,
    targets: edits.targets.map((one, at) => (at === index ? picked : one)),
    off: edits.off.filter((key) => key !== refKey(was)),
  }
}

/** `edits` with the target `key` left out, or kept again. */
export const toggleTarget = (edits: DraftEdits, key: string): DraftEdits => ({
  ...edits,
  off: edits.off.includes(key) ? edits.off.filter((one) => one !== key) : [...edits.off, key],
})

/**
 * Whether I changed what Claude wrote: an input, the targets that launch, or the workspace it
 * would have run in (`initial`). The card then asks why, for Claude.
 */
export const draftChanged = (draft: LaunchDraft, edits: DraftEdits, initial: DraftEdits): boolean =>
  [...new Set([...Object.keys(draft.asked.inputs), ...Object.keys(edits.inputs)])].some((name) =>
    inputChanged(draft, edits, name),
  ) ||
  fingerprint(draft.asked.targets.map(refKey)) !== fingerprint(keptTargets(edits).map(refKey)) ||
  (edits.workspace !== initial.workspace && edits.workspace !== null)

/**
 * How many files are uncommitted in the folder `placement` runs in, as `git` last read its
 * workspace: its main checkout's, or its worktree's; `null` when git did not say, or for a
 * checkout of its own.
 */
export const uncommittedOf = (
  placement: Pick<PlannedPlacement, "checkout"> | null | undefined,
  git: WorkspaceGit | null,
): number | null => {
  const checkout = placement?.checkout
  if (git === null || checkout === undefined) return null
  switch (checkout._tag) {
    case "Main":
      return git.status?.files.length ?? null
    case "Existing":
      return git.worktrees.find((one) => one.path === checkout.path)?.dirty ?? null
    default:
      return null
  }
}

/**
 * The run under way that holds each target of `launchable` when it is `exclusive` (its claim,
 * `<subjectKey>@<targetKey>`), by `refKey`: a run of the batch on it waits for that one.
 */
export const heldTargetsOf = (
  launchable: Pick<Launchable, "subject" | "exclusive">,
  targets: ReadonlyArray<TargetRef>,
  runs: ReadonlyArray<Pick<RunSummary, "id" | "status" | "claims">>,
): ReadonlyMap<string, string> => {
  const held = new Map<string, string>()
  if (launchable.exclusive !== true) return held
  for (const target of targets) {
    const claim = `${subjectKey(launchable.subject)}@${targetKey(target)}`
    const run = runs.find((one) => one.claims.target === claim && isRunUnderWay(one.status))
    if (run !== undefined) held.set(refKey(target), run.id)
  }
  return held
}
